/**
 * Stage I3c — disposable PG 5556 pins-v1 dual-read + CAS.
 * Synthetic fixtures only. Never writes operator public / 5545 / 5544.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {
  DISPOSABLE_PG_PORT,
  registerPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {readPersonalState, savePersonalState} from '../../server/personal-store.mjs';
import {performanceCatalogContentSha256} from '../../src/performance-catalog-release.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
} from '../../src/workspace-reference-pins.js';
import {
  fingerprintPinsWorkspaceReferences,
  fingerprintWorkspaceReferences,
} from '../../src/workspace-reference-fingerprint.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');
const fixture = (name) => JSON.parse(readFileSync(
  fileURLToPath(new URL(`../fixtures/performance-catalog/${name}`, import.meta.url)),
  'utf8',
));

function disposableTarget(schema) {
  return {
    port: DISPOSABLE_PG_PORT,
    database: process.env.GL_DB_NAME || 'garageledger',
    schema,
    allowDisposableWrite: true,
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

async function registerTree(pool, schema, provider, version, body) {
  const client = await pool.connect();
  try {
    return await registerPerformanceCatalogRelease(client, {
      provider,
      version,
      sourceUrl: `fixture://${provider}/${version}`,
      body,
    }, disposableTarget(schema));
  } finally {
    client.release();
  }
}

function carRow() {
  return {
    raw: {carId: 'synth-alpha', car: 'Synthetic Alpha', locked: false, star: 5, upgStar: 0, evo: false, oc: false, noEip: false},
    revision: 1,
    current: null,
    status: 'missing',
    history: [],
    parts: {},
    evoParts: {},
    active: true,
  };
}

test('I3c dual-write save/read expand equals embedded trees; bad pin does not bump revision', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = fixture('synthetic-asec-tree.json');
    const a9Body = fixture('synthetic-a9-tree.json');
    const asec = await registerTree(pool, schema, 'asec', 'pins-asec-1', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'pins-a9-1', a9Body);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'pins-asec-1',
      a9Version: 'pins-a9-1',
    });

    const ownerKey = `account:i3c-${schema.slice(-8)}`;
    const dualState = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [carRow()],
      imports: [{at: '2026-12-16T00:00:00.000Z', source: {kind: 'fixture'}}],
      catalog: views.merged,
      catalogViews: views,
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      catalog_overlays: {
        'synth-alpha': {
          patch: {note: 'deferred'},
          provenance: {kind: 'manual_correction', at: '2026-12-16T00:00:00.000Z'},
          engine: 'deferred-i3d',
        },
      },
      meta: {policy: 'merged_strict'},
    };

    const saved = await savePersonalState(pool, ownerKey, 0, dualState, 'jsonb');
    assert.equal(saved.revision, '1');
    assert.equal(saved.referenceFingerprint, await fingerprintWorkspaceReferences(dualState));

    const client = await pool.connect();
    let read;
    try {
      await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      read = await readPersonalState(client, ownerKey, 'jsonb');
    } finally {
      client.release();
    }
    assert.equal(read.revision, '1');
    assert.deepEqual(Object.keys(read.state.catalogViews.asec).sort(), Object.keys(views.asec).sort());
    assert.equal(read.state.catalog_overlays['synth-alpha'].engine, 'deferred-i3d');
    // Personal cars / overlays preserved; EVO pointers untouched (none created).
    assert.equal(read.state.cars[0].raw.carId, 'synth-alpha');

    const {rows: [before]} = await pool.query(
      `SELECT revision::text AS revision FROM workspaces WHERE id = $1`,
      [ownerKey],
    );
    await assert.rejects(
      () => savePersonalState(pool, ownerKey, 1, {
        ...dualState,
        reference_pins: {
          ...dualState.reference_pins,
          asec: {...dualState.reference_pins.asec, sha256: 'b'.repeat(64)},
        },
      }, 'jsonb'),
      (e) => e.code === 'corrupt_release',
    );
    const {rows: [after]} = await pool.query(
      `SELECT revision::text AS revision FROM workspaces WHERE id = $1`,
      [ownerKey],
    );
    assert.equal(after.revision, before.revision);

    // Concurrent revision conflict still works (Tier A CAS).
    await assert.rejects(
      () => savePersonalState(pool, ownerKey, 0, dualState, 'jsonb'),
      (e) => e.code === 'REVISION_CONFLICT',
    );

    // Omit-save with pins fingerprint preserves trees + pins.
    const pinsFp = await fingerprintPinsWorkspaceReferences(dualState);
    const omitted = await savePersonalState(pool, ownerKey, 1, {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [{...carRow(), revision: 2}],
      imports: dualState.imports,
      meta: dualState.meta,
      reference_pins: dualState.reference_pins,
      catalog_overlays: dualState.catalog_overlays,
    }, 'jsonb', {
      omitUnchangedReferences: true,
      referenceFingerprint: pinsFp,
    });
    assert.equal(omitted.revision, '2');
    const client2 = await pool.connect();
    try {
      await client2.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      const again = await readPersonalState(client2, ownerKey, 'jsonb');
      assert.ok(again.state.catalog?.['synth-alpha']);
      assert.equal(again.state.cars[0].revision, 2);
      assert.equal(again.state.reference_pins.asec.release_id, asec.release_id);
    } finally {
      client2.release();
    }
  });
});

test('I3c missing release and id-only triad refusal; default pointers unused', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = fixture('synthetic-asec-tree.json');
    const a9Body = fixture('synthetic-a9-tree.json');
    const asec = await registerTree(pool, schema, 'asec', 'pins-asec-2', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'pins-a9-2', a9Body);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id, a9ReleaseId: a9.release_id,
    });
    const ownerKey = `account:i3c-miss-${schema.slice(-8)}`;
    await assert.rejects(
      () => savePersonalState(pool, ownerKey, 0, {
        schema: 'garageledger-1',
        workspace_storage: 'pins-v1',
        cars: [carRow()],
        imports: [],
        catalog: views.merged,
        catalogViews: views,
        reference_pins: {
          asec: {release_id: '999999', sha256: performanceCatalogContentSha256(asecBody), provider: 'asec'},
          a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
          merged_policy: {id: 'merged_strict', version: 1},
        },
      }, 'jsonb'),
      (e) => e.code === 'missing_release',
    );
    const {rows} = await pool.query(`SELECT 1 FROM workspaces WHERE id = $1`, [ownerKey]);
    assert.equal(rows.length, 0);
    const {rows: pointers} = await pool.query(`SELECT 1 FROM evo_reference_pointers`);
    assert.equal(pointers.length, 0);
  });
});
