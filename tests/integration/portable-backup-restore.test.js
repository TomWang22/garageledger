/**
 * Stage I4a — portable garageledger-1 backup restore (register-or-pin).
 * Synthetic fixtures only on disposable 5556. Never touches tw5126 / sealed sets /
 * garageledger-export-1 analysis exports.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  DISPOSABLE_PG_PORT,
  findPerformanceCatalogReleaseBySha,
  registerPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {readPersonalState, savePersonalState} from '../../server/personal-store.mjs';
import {providerRowContentSha256} from '../../src/catalog-overlays.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
  expandPinsV1,
} from '../../src/workspace-reference-pins.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';
import {VENOM_ID, venomTree} from '../fixtures/performance-catalog/venom-provider-row.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');
const fixture = (name) => JSON.parse(readFileSync(
  new URL(`../fixtures/performance-catalog/${name}`, import.meta.url),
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
      sourceUrl: `fixture://i4a/${provider}/${version}`,
      body,
    }, disposableTarget(schema));
  } finally {
    client.release();
  }
}

test('I4a remap by sha across disposable schemas; register-from-trees; fail-closed', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', 41.77);

  // --- Schema A: register originals, build portable backup snapshot ---
  let portable;
  await withPerfSchema(async ({pool, schema}) => {
    const asec = await registerTree(pool, schema, 'asec', 'venom-asec', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'venom-a9', a9Body);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'venom-asec',
      a9Version: 'venom-a9',
    });
    const baseSha = await providerRowContentSha256(views.a9[VENOM_ID]);
    const overlay = {
      [VENOM_ID]: {
        base_provider: 'a9garage',
        base_sha256: baseSha,
        provenance: {
          kind: 'manual_correction',
          at: '2026-12-16T00:00:00.000Z',
          note: 'i4a synthetic venom',
          surgical: {stars: 5, metric: 'nitro', oldValue: 41.77, newValue: 41.09},
        },
        engine: 'catalog-overlays-v1',
      },
    };
    const load = async (pin) => {
      const map = {
        [asec.release_id]: {
          status: 'verified', release_id: asec.release_id, provider: 'asec',
          version: 'venom-asec', sha256: asec.sha256, kind: 'performance', body: asecBody,
        },
        [a9.release_id]: {
          status: 'verified', release_id: a9.release_id, provider: 'a9garage',
          version: 'venom-a9', sha256: a9.sha256, kind: 'performance', body: a9Body,
        },
      };
      return map[pin.release_id] || {status: 'missing', release_id: pin.release_id, provider: pin.provider};
    };
    const expanded = await expandPinsV1({
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [{
        raw: {
          carId: VENOM_ID, car: 'Hennessey Venom F5', locked: false, star: 5,
          upgStar: 0, evo: false, oc: false, noEip: false,
        },
        revision: 1, current: null, status: 'missing', history: [],
        parts: {}, evoParts: {}, active: true,
        evo_configuration: {reference_selection: {provider: 'asec-evo', release_id: '42'}},
      }],
      imports: [],
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      catalog_overlays: overlay,
    }, load);

    const ownerKey = `account:i4a-src-${schema.slice(-8)}`;
    await savePersonalState(pool, ownerKey, 0, {
      ...expanded,
      meta: {policy: 'merged_strict'},
    }, 'jsonb', {performanceCatalogTarget: disposableTarget(schema)});

    const client = await pool.connect();
    try {
      await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      const read = await readPersonalState(client, ownerKey, 'jsonb');
      portable = JSON.parse(JSON.stringify(read.state));
      assert.equal(portable.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.equal(portable.cars[0].evo_configuration.reference_selection.release_id, '42');
    } finally {
      client.release();
    }

    // Capture original release shas for remap target schema.
    portable.__asec_sha = asec.sha256;
    portable.__a9_sha = a9.sha256;
  });

  assert.ok(portable?.reference_pins);
  assert.ok(portable.catalog_overlays?.[VENOM_ID]);

  // --- Schema B: foreign ids, no local releases → register-from-trees ---
  await withPerfSchema(async ({pool, schema}) => {
    const foreign = {
      ...portable,
      reference_pins: {
        ...portable.reference_pins,
        asec: {...portable.reference_pins.asec, release_id: '999001'},
        a9: {...portable.reference_pins.a9, release_id: '999002'},
      },
    };
    // Pin shas still point at Schema A bodies; trees are present → register views.
    const ownerKey = `account:i4a-reg-${schema.slice(-8)}`;
    const saved = await savePersonalState(pool, ownerKey, 0, foreign, 'jsonb', {
      performanceCatalogTarget: disposableTarget(schema),
    });
    assert.equal(saved.revision, '1');

    const client = await pool.connect();
    try {
      await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      const read = await readPersonalState(client, ownerKey, 'jsonb');
      assert.notEqual(read.state.reference_pins.asec.release_id, '999001');
      assert.equal(read.state.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.equal(read.state.cars[0].evo_configuration.reference_selection.release_id, '42');
      assert.equal(read.state.catalog_overlays[VENOM_ID].provenance.surgical.newValue, 41.09);
      // EVO pointers untouched.
      const {rows: [evoCount]} = await client.query(
        `SELECT count(*)::int AS n FROM evo_reference_pointers`,
      );
      assert.equal(evoCount.n, 0);
    } finally {
      client.release();
    }

    // Missing trees + unknown pin fingerprints → UNRECOVERABLE; revision unchanged.
    const pinsOnly = {
      ...foreign,
      catalog: {},
      catalogViews: {asec: {}, a9: {}, merged: {}},
      reference_pins: {
        asec: {release_id: '1', sha256: 'd'.repeat(64), provider: 'asec'},
        a9: {release_id: '2', sha256: 'e'.repeat(64), provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
    };
    delete pinsOnly.performance_release_trees;
    await assert.rejects(
      () => savePersonalState(pool, ownerKey, 1, pinsOnly, 'jsonb', {
        performanceCatalogTarget: disposableTarget(schema),
      }),
      (e) => e.code === 'UNRECOVERABLE_REFERENCE',
    );
    const {rows: [rev]} = await pool.query(
      `SELECT revision::text AS revision FROM workspaces WHERE id=$1`,
      [ownerKey],
    );
    assert.equal(rev.revision, '1');
  });

  // --- Schema C: pre-register identical original trees → remap by sha ---
  await withPerfSchema(async ({pool, schema}) => {
    const asec = await registerTree(pool, schema, 'asec', 'venom-asec-remap', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'venom-a9-remap', a9Body);
    assert.equal(asec.sha256, portable.__asec_sha);
    assert.equal(a9.sha256, portable.__a9_sha);

    const remappable = {
      ...portable,
      reference_pins: {
        asec: {release_id: '888001', sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: '888002', sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      // Overlays bind to Schema A row fingerprint; after remap rebuild, base may go stale —
      // rebuild overlay against remapped A9 row for this rehearsal.
    };
    // Recompute overlay against the local A9 view so apply succeeds after remap rebuild.
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
    });
    const baseSha = await providerRowContentSha256(views.a9[VENOM_ID]);
    remappable.catalog_overlays = {
      [VENOM_ID]: {
        ...portable.catalog_overlays[VENOM_ID],
        base_sha256: baseSha,
      },
    };

    const ownerKey = `account:i4a-remap-${schema.slice(-8)}`;
    // Remap does not need registerTarget when shas already exist.
    const saved = await savePersonalState(pool, ownerKey, 0, remappable, 'jsonb');
    assert.equal(saved.revision, '1');

    const client = await pool.connect();
    try {
      await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      const read = await readPersonalState(client, ownerKey, 'jsonb');
      assert.equal(read.state.reference_pins.asec.release_id, asec.release_id);
      assert.equal(read.state.reference_pins.a9.release_id, a9.release_id);
      assert.equal(read.state.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);

      const bySha = await findPerformanceCatalogReleaseBySha(client, {
        sha256: asec.sha256,
        provider: 'asec',
      });
      assert.equal(bySha.status, 'verified');
      assert.equal(bySha.release_id, asec.release_id);
    } finally {
      client.release();
    }
  });
});

test('I4a legacy synthetic trees without pins still save; dual-store keeps pins when present', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = fixture('synthetic-asec-tree.json');
    const a9Body = fixture('synthetic-a9-tree.json');
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: '1',
      a9ReleaseId: '2',
    });
    const ownerKey = `account:i4a-legacy-${schema.slice(-8)}`;
    const legacy = {
      schema: 'garageledger-1',
      cars: [],
      imports: [],
      catalog: views.merged,
      catalogViews: views,
      meta: {policy: 'merged_strict'},
    };
    const saved = await savePersonalState(pool, ownerKey, 0, legacy, 'dual');
    assert.equal(saved.revision, '1');

    const asec = await registerTree(pool, schema, 'asec', 'synth-asec', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'synth-a9', a9Body);
    const pinnedViews = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'synth-asec',
      a9Version: 'synth-a9',
    });
    const pinsState = {
      schema: 'garageledger-1',
      cars: [],
      imports: [],
      catalog: pinnedViews.merged,
      catalogViews: pinnedViews,
      workspace_storage: 'pins-v1',
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      performance_release_trees: {asec: asecBody, a9: a9Body},
      meta: {policy: 'merged_strict'},
    };
    await savePersonalState(pool, ownerKey, 1, pinsState, 'dual', {
      performanceCatalogTarget: disposableTarget(schema),
    });
    const client = await pool.connect();
    try {
      await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      const read = await readPersonalState(client, ownerKey, 'dual');
      assert.equal(read.state.workspace_storage, 'pins-v1');
      assert.equal(read.state.reference_pins.asec.sha256, asec.sha256);
      assert.ok(read.state.catalogViews.asec);
    } finally {
      client.release();
    }
  });
});
