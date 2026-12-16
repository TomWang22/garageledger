/**
 * Stage I3b — disposable PG 5556 registration / verify.
 * Synthetic fixtures only. Applies 006–008 inside throwaway schemas.
 * Never writes to operator public schema; protected-target rejects are simulated.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {
  DISPOSABLE_PG_PORT,
  OPERATOR_REGISTER_APP_NAME,
  dryRunPerformanceCatalogRegistration,
  normalizeOperatorRegistrationTarget,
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

function disposableTarget(schema, overrides = {}) {
  return {
    port: DISPOSABLE_PG_PORT,
    database: process.env.GL_DB_NAME || 'garageledger',
    schema,
    allowDisposableWrite: true,
    ...overrides,
  };
}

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

async function register(pool, schema, payload, options = {}) {
  const client = await pool.connect();
  try {
    return await registerPerformanceCatalogRelease(
      client,
      payload,
      disposableTarget(schema),
      options,
    );
  } finally {
    client.release();
  }
}

test('I3b dry-run then register idempotent; verify; conflict on different body', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const base = input();
    const dry = await dryRunPerformanceCatalogRegistration(pool, base);
    assert.equal(dry.status, 'would_register');
    assert.equal(Object.hasOwn(dry, 'body'), false);

    const first = await register(pool, schema, base);
    assert.equal(first.status, 'registered');
    assert.match(first.release_id, /^\d+$/);
    assert.equal(first.target_schema, schema);

    const second = await register(pool, schema, base);
    assert.equal(second.status, 'already_registered');
    assert.equal(second.release_id, first.release_id);

    const verified = await verifyPerformanceCatalogRelease(pool, {releaseId: first.release_id});
    assert.equal(verified.status, 'verified');
    assert.equal(verified.sha256, performanceCatalogContentSha256(base.body));

    const conflictBody = {...base.body, 'synth-alpha': {...base.body['synth-alpha'], rank: 9999}};
    await assert.rejects(
      () => register(pool, schema, {...base, body: conflictBody}),
      (e) => e instanceof PerformanceCatalogError && e.code === 'identity_conflict',
    );
  });
});

test('I3b concurrent identical registrations collapse to one release', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const base = input({version: 'concurrent-identical'});
    const results = await Promise.all([
      register(pool, schema, base),
      register(pool, schema, base),
      register(pool, schema, base),
    ]);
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
  await withPerfSchema(async ({pool, schema}) => {
    const a = input({version: 'concurrent-conflict', body: fixture('synthetic-asec-tree.json')});
    const b = input({
      version: 'concurrent-conflict',
      body: fixture('synthetic-a9-tree.json'),
    });
    const run = async (payload) => {
      try {
        return await register(pool, schema, payload);
      } catch (error) {
        return {status: 'error', code: error.code, message: error.message};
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

test('I3b injected failure after header insert rolls back with no orphans', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const base = input({version: 'atomic-inject'});
    await assert.rejects(
      () => register(pool, schema, base, {testFailureInjection: 'after_header_insert'}),
      (e) => e instanceof PerformanceCatalogError && e.code === 'test_injected_failure',
    );
    const {rows: headers} = await pool.query(
      `SELECT 1 FROM catalog_releases WHERE kind='performance' AND version='atomic-inject'`,
    );
    const {rows: payloads} = await pool.query(
      `SELECT 1 FROM performance_catalog_payloads`,
    );
    assert.equal(headers.length, 0);
    assert.equal(payloads.length, 0);
  });
});

test('I3b header-only and corrupt releases never report already_registered', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const base = input({version: 'header-only'});
    const sha = performanceCatalogContentSha256(base.body);
    const client = await pool.connect();
    let releaseId;
    try {
      await client.query('BEGIN');
      const {rows: [rel]} = await client.query(
        `INSERT INTO catalog_releases(provider, version, source_url, sha256, kind, provenance)
         VALUES ($1,$2,$3,$4,'performance','{"storage_registration_only":true}'::jsonb)
         RETURNING id::text AS id`,
        [base.provider, base.version, base.sourceUrl, sha],
      );
      releaseId = rel.id;
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    const missingPayload = await verifyPerformanceCatalogRelease(pool, {releaseId});
    assert.equal(missingPayload.status, 'missing_payload');

    await assert.rejects(
      () => register(pool, schema, base),
      (e) => e instanceof PerformanceCatalogError && e.code === 'missing_payload',
    );

    // Complete a distinct synthetic body, delete payload (allowed without holds),
    // then refuse idempotent already_registered (no silent repair).
    const complete = await register(pool, schema, input({
      version: 'corrupt-base',
      body: fixture('synthetic-a9-tree.json'),
    }));
    await pool.query(
      `DELETE FROM performance_catalog_payloads WHERE release_id = $1::bigint`,
      [complete.release_id],
    );
    const afterDelete = await verifyPerformanceCatalogRelease(pool, {releaseId: complete.release_id});
    assert.equal(afterDelete.status, 'missing_payload');
    await assert.rejects(
      () => register(pool, schema, input({
        version: 'corrupt-base',
        body: fixture('synthetic-a9-tree.json'),
      })),
      (e) => e.code === 'missing_payload',
    );
  });
});

test('I3b disposable-target guard: missing auth, public schema, and direct store bypass', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const base = input({version: 'guard-check'});
    const client = await pool.connect();
    try {
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base),
        (e) => e.code === 'authorization_required',
      );
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base, disposableTarget(schema, {
          allowDisposableWrite: false,
        })),
        (e) => e.code === 'authorization_required',
      );
      // Simulated protected target — never points register at real operator public writes.
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base, disposableTarget('public', {
          allowDisposableWrite: true,
        })),
        (e) => e.code === 'forbidden_target',
      );
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base, disposableTarget(schema, {
          port: 5545,
        })),
        (e) => e.code === 'forbidden_target',
      );
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base, disposableTarget(schema, {
          database: 'not_the_connected_db',
        })),
        (e) => e.code === 'target_mismatch',
      );
      // Operator path normalize OK, but disposable pool app_name cannot satisfy Docker operator probe.
      // This must not write to public — expect ambiguous_target (wrong application_name).
      const operatorTarget = normalizeOperatorRegistrationTarget({
        port: DISPOSABLE_PG_PORT,
        database: process.env.GL_DB_NAME || 'garageledger',
        schema: 'public',
        confirmOperatorSchema: 'public',
        allowOperatorWrite: true,
      });
      assert.equal(operatorTarget.kind, 'operator');
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base, operatorTarget),
        (e) => e.code === 'ambiguous_target' && e.message.includes(OPERATOR_REGISTER_APP_NAME),
      );
      await assert.rejects(
        () => registerPerformanceCatalogRelease(client, base, {
          ...operatorTarget,
          database: 'not_the_connected_db',
        }),
        (e) => e.code === 'ambiguous_target' || e.code === 'target_mismatch',
      );
    } finally {
      client.release();
    }

    // search_path fallback cannot redirect: after SET LOCAL to disposable schema only,
    // writes land in schema, not public.
    const registered = await register(pool, schema, base);
    const {rows: [loc]} = await pool.query(
      `SELECT n.nspname
       FROM catalog_releases r
       JOIN pg_class c ON c.oid = 'catalog_releases'::regclass
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE r.id = $1::bigint`,
      [registered.release_id],
    );
    assert.equal(loc.nspname, schema);
    assert.notEqual(loc.nspname, 'public');
  });
});

test('I3b merged lineage registration; identical content under new version returns already_registered', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = fixture('synthetic-asec-tree.json');
    const a9Body = fixture('synthetic-a9-tree.json');
    const asec = await register(pool, schema, {
      provider: 'asec', version: 'lineage-asec', sourceUrl: 'fixture://asec', body: asecBody,
    });
    const a9 = await register(pool, schema, {
      provider: 'a9garage', version: 'lineage-a9', sourceUrl: 'fixture://a9', body: a9Body,
    });
    const mergedBody = {merged: true, cars: Object.keys(asecBody)};
    const merged = await register(pool, schema, {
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
    assert.equal(merged.status, 'registered');
    const {rows: [prov]} = await pool.query(
      `SELECT provenance FROM catalog_releases WHERE id = $1::bigint`, [merged.release_id],
    );
    assert.equal(prov.provenance.merged_lineage.asec_sha256, asec.sha256);
    assert.equal(prov.provenance.storage_registration_only, true);
    assert.equal(prov.provenance.reuse_attested, undefined);
    assert.equal(prov.provenance.redistribution_authorized, false);

    const again = await register(pool, schema, {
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
    assert.equal(again.status, 'already_registered');
    assert.equal(again.release_id, merged.release_id);
  });
});

test('I3b immutability: registered payload cannot change; dry-run conflict status', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const reg = await register(pool, schema, input({version: 'immutable-1'}));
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

test('I3b dry-run and verify remain read-only (no pointer/workspace writes)', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const base = input({version: 'readonly-check'});
    await dryRunPerformanceCatalogRegistration(pool, base);
    await verifyPerformanceCatalogRelease(pool, {provider: 'asec', version: 'readonly-check'});
    const {rows: releases} = await pool.query(
      `SELECT 1 FROM catalog_releases WHERE kind='performance' AND version='readonly-check'`,
    );
    assert.equal(releases.length, 0);
    const {rows: pointers} = await pool.query(
      `SELECT 1 FROM evo_reference_pointers LIMIT 1`,
    );
    assert.equal(pointers.length, 0);
    // No personal workspace tables mutated by dry-run/verify; accounts exist from fixture but
    // personal_garages remain empty of performance registration side effects.
    const {rows: [pg]} = await pool.query(`SELECT count(*)::int AS n FROM personal_garages`);
    assert.equal(pg.n, 0);
    // Valid disposable registration still succeeds under the same schema.
    const ok = await register(pool, schema, base);
    assert.equal(ok.status, 'registered');
  });
});
