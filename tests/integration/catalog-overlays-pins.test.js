/**
 * Stage I3d — disposable 5556 pins-v1 + Venom catalog_overlays.
 * Synthetic fixtures only. Never writes operator public / tw5126.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  DISPOSABLE_PG_PORT,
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
      sourceUrl: `fixture://venom/${provider}/${version}`,
      body,
    }, disposableTarget(schema));
  } finally {
    client.release();
  }
}

test('I3d Venom overlay apply on pins expand; stale withhold; malformed rejects save', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = venomTree('asec', 41.77);
    const a9Retained = venomTree('a9garage', 41.77);
    const a9Corrected = venomTree('a9garage', 41.09);
    const asec = await registerTree(pool, schema, 'asec', 'venom-asec', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'venom-a9-retained', a9Retained);
    const a9New = await registerTree(pool, schema, 'a9garage', 'venom-a9-corrected', a9Corrected);

    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Retained, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'venom-asec',
      a9Version: 'venom-a9-retained',
    });
    const baseSha = await providerRowContentSha256(views.a9[VENOM_ID]);
    const overlay = {
      [VENOM_ID]: {
        base_provider: 'a9garage',
        base_sha256: baseSha,
        provenance: {
          kind: 'manual_correction',
          at: '2026-12-16T00:00:00.000Z',
          note: 'synthetic venom overlay',
          surgical: {stars: 5, metric: 'nitro', oldValue: 41.77, newValue: 41.09},
        },
        engine: 'catalog-overlays-v1',
      },
    };

    const load = async (pin) => {
      const map = {
        [asec.release_id]: {
          status: 'verified',
          release_id: asec.release_id,
          provider: 'asec',
          version: 'venom-asec',
          sha256: asec.sha256,
          kind: 'performance',
          body: asecBody,
        },
        [a9.release_id]: {
          status: 'verified',
          release_id: a9.release_id,
          provider: 'a9garage',
          version: 'venom-a9-retained',
          sha256: a9.sha256,
          kind: 'performance',
          body: a9Retained,
        },
        [a9New.release_id]: {
          status: 'verified',
          release_id: a9New.release_id,
          provider: 'a9garage',
          version: 'venom-a9-corrected',
          sha256: a9New.sha256,
          kind: 'performance',
          body: a9Corrected,
        },
      };
      return map[pin.release_id] || {status: 'missing', release_id: pin.release_id, provider: pin.provider};
    };

    const expanded = await expandPinsV1({
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [],
      imports: [],
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      catalog_overlays: overlay,
    }, load);
    assert.deepEqual(expanded.overlay_results.applied, [VENOM_ID]);
    assert.equal(expanded.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
    assert.equal(expanded.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.acceleration, 79.99);
    assert.equal(expanded.catalogViews.asec[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.77);

    const ownerKey = `account:i3d-${schema.slice(-8)}`;
    const dualState = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [{
        raw: {
          carId: VENOM_ID,
          car: 'Hennessey Venom F5',
          locked: false,
          star: 5,
          upgStar: 0,
          evo: false,
          oc: false,
          noEip: false,
        },
        revision: 1,
        current: null,
        status: 'missing',
        history: [],
        parts: {},
        evoParts: {},
        active: true,
      }],
      imports: [],
      catalog: expanded.catalog,
      catalogViews: expanded.catalogViews,
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      catalog_overlays: overlay,
      overlay_results: expanded.overlay_results,
      meta: {policy: 'merged_strict'},
    };
    const saved = await savePersonalState(pool, ownerKey, 0, dualState, 'jsonb');
    assert.equal(saved.revision, '1');

    const client = await pool.connect();
    try {
      await client.query(`SELECT set_config('app.owner_key', $1, true)`, [ownerKey]);
      const read = await readPersonalState(client, ownerKey, 'jsonb');
      assert.equal(read.state.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.equal(read.state.catalog_overlays[VENOM_ID].base_sha256, baseSha);
      assert.deepEqual(read.state.overlay_results.applied, [VENOM_ID]);
      // Personal car / EVO-shaped fields preserved; no pointer activation.
      assert.equal(read.state.cars[0].raw.carId, VENOM_ID);
      assert.equal(read.state.cars[0].raw.evo, false);
      assert.equal(read.state.cars[0].evoParts && Object.keys(read.state.cars[0].evoParts).length, 0);
    } finally {
      client.release();
    }

    // Malformed overlay rejects save; revision CAS unchanged (atomicity).
    await assert.rejects(
      () => savePersonalState(pool, ownerKey, 1, {
        ...dualState,
        catalog_overlays: {[VENOM_ID]: {base_provider: 'a9garage', patch: {evil: true}}},
      }, 'jsonb'),
      (e) => e.code === 'UNSUPPORTED_OVERLAY_CONFIGURATION',
    );
    const {rows: [rev]} = await pool.query(
      `SELECT revision::text AS revision FROM workspaces WHERE id=$1`,
      [ownerKey],
    );
    assert.equal(rev.revision, '1');

    // Conflicting surgical+patch fails closed without bumping revision.
    await assert.rejects(
      () => savePersonalState(pool, ownerKey, 1, {
        ...dualState,
        catalog_overlays: {
          [VENOM_ID]: {
            ...overlay[VENOM_ID],
            patch: {raw: {star_profiles: {5: {stats: {nitro: 40}}}}},
          },
        },
      }, 'jsonb'),
      (e) => e.code === 'OVERLAY_CONFLICT',
    );
    const {rows: [rev2]} = await pool.query(
      `SELECT revision::text AS revision FROM workspaces WHERE id=$1`,
      [ownerKey],
    );
    assert.equal(rev2.revision, '1');

    // Immutable payloads: personal overlay metadata never lands in performance_catalog_payloads.
    const {rows: payloads} = await pool.query(
      `SELECT body::text AS text FROM performance_catalog_payloads`,
    );
    assert.ok(payloads.length >= 2);
    for (const row of payloads) {
      assert.equal(row.text.includes('catalog-overlays-v1'), false);
      assert.equal(row.text.includes('manual_correction'), false);
      assert.equal(row.text.includes('synthetic venom overlay'), false);
    }

    // EVO pointer tables remain empty (no activation / registration).
    const {rows: [evoCount]} = await pool.query(
      `SELECT count(*)::int AS n FROM evo_reference_pointers`,
    );
    assert.equal(evoCount.n, 0);

    // Cross-account isolation: second owner cannot read first owner's workspace overlays.
    const otherKey = `account:i3d-other-${schema.slice(-6)}`;
    const otherClient = await pool.connect();
    try {
      await otherClient.query(`SELECT set_config('app.owner_key', $1, true)`, [otherKey]);
      const otherRead = await readPersonalState(otherClient, otherKey, 'jsonb');
      assert.equal(otherRead.state, null);
    } finally {
      otherClient.release();
    }

    // Stale overlay against already-corrected release withholds (no double apply).
    const staleExpanded = await expandPinsV1({
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [],
      imports: [],
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9New.release_id, sha256: a9New.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      catalog_overlays: overlay,
    }, load);
    assert.deepEqual(staleExpanded.overlay_results.stale, [VENOM_ID]);
    assert.deepEqual(staleExpanded.overlay_results.applied, []);
    assert.equal(staleExpanded.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
  });
});
