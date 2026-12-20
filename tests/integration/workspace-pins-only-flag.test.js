/**
 * Stage I5 — disposable PG 5556: GL_WORKSPACE_PINS_ONLY on a fresh schema.
 * Never touches tw5126's live row, account:fdd44f8b's live row, 5545, or 5544.
 * Protected-owner cases use those key strings only inside gl_account_test_* on 5556.
 * GL_DROP_DURABLE_CATALOG_MIRROR stays off except for the boot-refusal child, which exits before listen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {calculateReferenceRank} from '../../src/reference-rank.js';
import {stableStringify} from '../../src/shell-chrome.js';
import {empty, ingest} from '../../src/model.js';
import {
  createHttpPerformanceReleaseLoader,
  hydrateWorkspaceForClient,
} from '../../src/workspace-client-hydrate.js';
import {providerRowContentSha256} from '../../src/catalog-overlays.js';
import {
  deriveCatalogViewsFromPerformanceTrees,
  expandPinsV1,
} from '../../src/workspace-reference-pins.js';
import {fingerprintPinsWorkspaceReferences} from '../../src/workspace-reference-fingerprint.js';
import {savePersonalState, readPersonalState} from '../../server/personal-store.mjs';
import {
  DISPOSABLE_PG_PORT,
  registerPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';
import {VENOM_ID, venomTree} from '../fixtures/performance-catalog/venom-provider-row.js';

const FORBIDDEN_PORTS = new Set(['5544', '5545']);
if (FORBIDDEN_PORTS.has(String(process.env.GL_DB_PORT || ''))) {
  throw new Error(`Stage I5 refuses port ${process.env.GL_DB_PORT}`);
}
if (process.env.GL_DROP_DURABLE_CATALOG_MIRROR === 'true') {
  throw new Error('Stage I5 refuses to run with GL_DROP_DURABLE_CATALOG_MIRROR enabled');
}
if (process.env.GL_WORKSPACE_PINS_ONLY === 'true') {
  throw new Error('Stage I5 enables GL_WORKSPACE_PINS_ONLY only on disposable API children');
}

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;
const sql = (name) => readFileSync(new URL(`../../db/${name}`, import.meta.url), 'utf8');
const FROZEN_OWNER = 'account:fdd44f8b-123a-4997-b455-e47e9743ed88';
const INSTALLED = {
  top_speed: {stage: 12, common: 8, rare: 4, epic: 1},
  acceleration: {stage: 12, common: 8, rare: 4, epic: 0},
  handling: {stage: 12, common: 8, rare: 4, epic: 0},
  nitro: {stage: 12, common: 8, rare: 4, epic: 0},
};

function calculationFingerprint(reference) {
  return createHash('sha256').update(stableStringify(calculateReferenceRank({
    reference,
    ownedStars: 5,
    installed: INSTALLED,
    selectedProvider: 'a9garage',
  }))).digest('hex');
}

function car(revision = 1) {
  return {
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
    revision,
    current: null,
    status: 'missing',
    history: [],
    parts: {},
    evoParts: {},
    active: true,
  };
}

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
  assert.equal(db.schema.startsWith('gl_account_test_'), true);
  try {
    for (const name of ['006_evo_catalog_publication.sql', '007_evo_pointer_deactivate.sql', '008_performance_catalog_releases.sql']) {
      await db.pool.query(sql(name));
    }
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
      sourceUrl: `fixture://i5/${provider}/${version}`,
      body,
    }, disposableTarget(schema));
  } finally {
    client.release();
  }
}

function cookieFromResponse(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().map((entry) => entry.split(';')[0]).join('; ');
  }
  return String(response.headers.get('set-cookie') || '')
    .split(/,(?=[^;]+?=)/)
    .map((entry) => entry.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function createOwner(base) {
  const username = `pins_${randomBytes(4).toString('hex')}`;
  const password = randomBytes(18).toString('hex');
  const bootstrap = await fetch(`${base}/auth/bootstrap`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
  });
  assert.equal(bootstrap.status, 201, await bootstrap.text());
  const cookie = cookieFromResponse(bootstrap);
  const me = await (await fetch(`${base}/auth/me`, {headers: {cookie}})).json();
  assert.equal(me.ownerKey.includes('fdd44f8b'), false);
  assert.equal(me.ownerKey.includes('tw5126'), false);
  return {cookie, csrf: me.csrfToken, ownerKey: me.ownerKey, username, password};
}

async function login(base, owner) {
  const response = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username: owner.username, password: owner.password}),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = cookieFromResponse(response);
  const me = await (await fetch(`${base}/auth/me`, {headers: {cookie}})).json();
  return {...owner, cookie, csrf: me.csrfToken, ownerKey: me.ownerKey};
}

function put(base, owner, body) {
  return fetch(`${base}/workspace`, {
    method: 'PUT',
    headers: {'Content-Type': 'application/json', cookie: owner.cookie, 'X-CSRF-Token': owner.csrf},
    body: JSON.stringify(body),
  });
}

async function durableRow(pool, ownerKey) {
  const {rows: [ws]} = await pool.query(
    `SELECT octet_length(state::text) AS text_bytes,
            pg_column_size(state) AS stored_bytes,
            (state ? 'catalog') AS has_catalog,
            (state ? 'catalogViews') AS has_views,
            (state ? 'performance_release_trees') AS has_trees,
            (state ? 'reference_pins') AS has_pins,
            (state ? 'catalog_overlays') AS has_overlays,
            (state ? 'overlay_results') AS has_overlay_results,
            state->>'workspace_storage' AS workspace_storage,
            revision::text AS revision
       FROM workspaces WHERE id = $1`,
    [ownerKey],
  );
  const {rows: [garage]} = await pool.query(
    `SELECT catalog_cache,
            (legacy_payload ? 'catalogViews') AS has_views,
            (legacy_payload ? 'reference_pins') AS has_pins,
            (legacy_payload ? 'performance_release_trees') AS has_trees,
            legacy_payload->'catalog_overlays' AS overlays
       FROM personal_garages WHERE owner_key = $1`,
    [ownerKey],
  );
  return {ws, garage};
}

const PINS_API = {
  GL_WORKSPACE_PINS_ONLY: 'true',
  GL_DROP_DURABLE_CATALOG_MIRROR: 'false',
  GL_PERSONAL_STORE: 'dual',
};

test('integration: pins-only flag strips durable trees, GET stays thin, protected owners are refused', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
  timeout: 120_000,
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = venomTree('asec', 41.77);
    const a9Body = venomTree('a9garage', 41.77);
    const asec = await registerTree(pool, schema, 'asec', 'i5-venom-asec', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'i5-venom-a9', a9Body);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'i5-venom-asec',
      a9Version: 'i5-venom-a9',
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
    const pins = {
      asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
      a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    };
    const load = async (pin) => {
      const map = {
        [String(asec.release_id)]: {status: 'verified', release_id: String(asec.release_id), provider: 'asec', version: 'i5-venom-asec', sha256: asec.sha256, kind: 'performance', provenance: {kind: 'performance'}, body: asecBody},
        [String(a9.release_id)]: {status: 'verified', release_id: String(a9.release_id), provider: 'a9garage', version: 'i5-venom-a9', sha256: a9.sha256, kind: 'performance', provenance: {kind: 'performance'}, body: a9Body},
      };
      return map[String(pin.release_id)] || {status: 'missing', release_id: String(pin.release_id), provider: pin.provider};
    };
    const skeleton = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [car(1)],
      imports: [{at: '2026-12-16T00:00:00.000Z', source: {kind: 'fixture'}}],
      reference_pins: pins,
      catalog_overlays: overlay,
      meta: {policy: 'merged_strict'},
    };
    const expanded = await expandPinsV1(skeleton, load);
    const dual = {
      ...skeleton,
      catalog: expanded.catalog,
      catalogViews: expanded.catalogViews,
    };
    const legacyFingerprint = calculationFingerprint(dual.catalog[VENOM_ID]);

    const protectedSaved = await savePersonalState(pool, FROZEN_OWNER, 0, dual, 'dual', {
      workspacePinsOnly: true,
      profile: true,
    });
    assert.equal(protectedSaved.workspacePinsOnly, 'refused');
    assert.equal(protectedSaved.profile.catalog_mirror, 'disabled');
    let protectedRow = await durableRow(pool, FROZEN_OWNER);
    assert.equal(protectedRow.ws.has_catalog, true);
    assert.equal(protectedRow.ws.workspace_storage, 'pins-v1');
    assert.equal(JSON.stringify(protectedRow.garage.catalog_cache) === '{}', false);

    const twSaved = await savePersonalState(pool, 'tw5126', 0, dual, 'jsonb', {workspacePinsOnly: true});
    assert.equal(twSaved.workspacePinsOnly, 'refused');
    const {rows: [tw]} = await pool.query(
      `SELECT (state ? 'catalog') AS has_catalog FROM workspaces WHERE id = 'tw5126'`,
    );
    assert.equal(tw.has_catalog, true);

    await assert.rejects(
      () => savePersonalState(pool, `account:i5-stack-${schema.slice(-6)}`, 0, dual, 'jsonb', {
        workspacePinsOnly: true,
        dropDurableCatalogMirror: true,
      }),
      (error) => error.code === 'PINS_ONLY_STACKED_WITH_CATALOG_MIRROR',
    );

    let api = await startApi(schema, PINS_API);
    try {
      let owner = await createOwner(api.base);
      const created = await put(api.base, owner, {revision: 0, state: dual, profile: true});
      assert.equal(created.status, 200, await created.clone().text());
      const createdBody = await created.json();
      assert.equal(createdBody.profile.workspace_pins_only, 'pins_only');
      assert.equal(createdBody.profile.catalog_mirror, 'disabled');
      assert.equal(createdBody.reference_fingerprint, await fingerprintPinsWorkspaceReferences(dual));

      let row = await durableRow(pool, owner.ownerKey);
      assert.equal(row.ws.has_catalog, false);
      assert.equal(row.ws.has_views, false);
      assert.equal(row.ws.has_trees, false);
      assert.equal(row.ws.has_overlay_results, false);
      assert.equal(row.ws.has_pins, true);
      assert.equal(row.ws.has_overlays, true);
      assert.equal(row.ws.workspace_storage, 'pins-v1');
      assert.equal(JSON.stringify(row.garage.catalog_cache), '{}');
      assert.equal(row.garage.has_views, false);
      assert.equal(row.garage.has_trees, false);
      assert.equal(row.garage.has_pins, true);
      assert.equal(row.garage.overlays[VENOM_ID].base_sha256, baseSha);

      const loadedResponse = await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}});
      assert.equal(loadedResponse.status, 200);
      const loaded = await loadedResponse.json();
      assert.equal(loaded.state.catalog, undefined);
      assert.equal(loaded.state.catalogViews, undefined);
      assert.equal(loaded.state.workspace_storage, 'pins-v1');
      assert.equal(loaded.reference_fingerprint, createdBody.reference_fingerprint);
      assert.throws(() => ingest(empty(), loaded.state), /Invalid backup/);
      const expandedGet = await hydrateWorkspaceForClient(loaded.state, load);
      assert.equal(expandedGet.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      const httpExpanded = await hydrateWorkspaceForClient(
        loaded.state,
        createHttpPerformanceReleaseLoader({apiBase: api.base}),
      );
      assert.equal(httpExpanded.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.equal(calculationFingerprint(httpExpanded.catalog[VENOM_ID]), legacyFingerprint);
      const thinBytes = JSON.stringify(loaded).length;
      const expandedBytes = JSON.stringify({...loaded, state: expandedGet}).length;
      assert.ok(thinBytes < expandedBytes, `thin GET ${thinBytes} should be smaller than expanded ${expandedBytes}`);
      assert.deepEqual(expandedGet.overlay_results.applied, [VENOM_ID]);
      assert.equal(calculationFingerprint(expandedGet.catalog[VENOM_ID]), legacyFingerprint);
      const hydrated = ingest(empty(), expandedGet);
      assert.equal(hydrated.cars[0].raw.carId, VENOM_ID);
      assert.equal(hydrated.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);

      const conflict = await put(api.base, owner, {revision: 0, state: dual});
      assert.equal(conflict.status, 409);
      assert.equal((await conflict.json()).code, 'REVISION_CONFLICT');
      assert.equal((await durableRow(pool, owner.ownerKey)).ws.revision, createdBody.revision);

      const slim = {
        schema: 'garageledger-1',
        workspace_storage: 'pins-v1',
        cars: [car(2)],
        imports: dual.imports,
        meta: dual.meta,
        reference_pins: pins,
        catalog_overlays: overlay,
      };
      const omitted = await put(api.base, owner, {
        revision: createdBody.revision,
        state: slim,
        reference_fingerprint: createdBody.reference_fingerprint,
        omit_unchanged_references: true,
      });
      assert.equal(omitted.status, 200, await omitted.clone().text());
      const omittedBody = await omitted.json();
      row = await durableRow(pool, owner.ownerKey);
      assert.equal(row.ws.has_catalog, false);
      assert.equal(row.ws.revision, omittedBody.revision);

      const pinsOnlyBody = {
        schema: 'garageledger-1',
        workspace_storage: 'pins-v1',
        cars: [car(3)],
        imports: dual.imports,
        meta: dual.meta,
        reference_pins: pins,
        catalog_overlays: overlay,
      };
      assert.throws(() => ingest(empty(), pinsOnlyBody), /Invalid backup/);
      const pinsPut = await put(api.base, owner, {revision: omittedBody.revision, state: pinsOnlyBody, profile: true});
      assert.equal(pinsPut.status, 200, await pinsPut.clone().text());
      const pinsBody = await pinsPut.json();
      assert.equal(pinsBody.profile.workspace_pins_only, 'pins_only');
      row = await durableRow(pool, owner.ownerKey);
      assert.equal(row.ws.has_catalog, false);
      assert.equal(row.ws.revision, pinsBody.revision);

      await api.stop();
      api = await startApi(schema, PINS_API);
      owner = await login(api.base, owner);
      const restarted = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
      assert.equal(restarted.state.cars[0].revision, 3);
      assert.equal(restarted.state.catalog, undefined);
      const restartedExpanded = await hydrateWorkspaceForClient(restarted.state, load);
      assert.equal(restartedExpanded.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.equal(calculationFingerprint(restartedExpanded.catalog[VENOM_ID]), legacyFingerprint);
      row = await durableRow(pool, owner.ownerKey);
      assert.equal(row.ws.has_catalog, false);
      assert.equal(row.ws.has_pins, true);

      const exportedResponse = await fetch(`${api.base}/workspace/export`, {headers: {cookie: owner.cookie}});
      assert.equal(exportedResponse.status, 200);
      const exported = await exportedResponse.json();
      assert.equal(exported.state.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.ok(exported.state.performance_release_trees?.asec);
      assert.equal(exported.reference_fingerprint, restarted.reference_fingerprint);
      ingest(empty(), exported.state);

      const restoreDb = await createIsolatedSchema();
      try {
        for (const name of ['006_evo_catalog_publication.sql', '007_evo_pointer_deactivate.sql', '008_performance_catalog_releases.sql']) {
          await restoreDb.pool.query(sql(name));
        }
        const restoreOwner = `account:i5-restore-${restoreDb.schema.slice(-8)}`;
        const restored = await savePersonalState(restoreDb.pool, restoreOwner, 0, exported.state, 'jsonb', {
          workspacePinsOnly: true,
          performanceCatalogTarget: disposableTarget(restoreDb.schema),
          profile: true,
        });
        assert.equal(restored.workspacePinsOnly, 'pins_only');
        const client = await restoreDb.pool.connect();
        try {
          await client.query(`SELECT set_config('app.owner_key', $1, true)`, [restoreOwner]);
          const read = await readPersonalState(client, restoreOwner, 'jsonb');
          assert.equal(read.state.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
          assert.equal(calculationFingerprint(read.state.catalog[VENOM_ID]), legacyFingerprint);
        } finally {
          client.release();
        }
        const {rows: [restoreWs]} = await restoreDb.pool.query(
          `SELECT (state ? 'catalog') AS has_catalog, (state ? 'reference_pins') AS has_pins
             FROM workspaces WHERE id = $1`,
          [restoreOwner],
        );
        assert.equal(restoreWs.has_catalog, false);
        assert.equal(restoreWs.has_pins, true);
        const {rows: releases} = await restoreDb.pool.query(
          `SELECT count(*)::int AS n FROM catalog_releases WHERE kind = 'performance'`,
        );
        assert.equal(releases[0].n, 2);
      } finally {
        await restoreDb.drop();
      }

      const legacy = {...restartedExpanded};
      delete legacy.workspace_storage;
      delete legacy.reference_pins;
      delete legacy.catalog_overlays;
      delete legacy.performance_release_trees;
      delete legacy.overlay_results;
      const rollback = await put(api.base, owner, {
        revision: pinsBody.revision,
        state: legacy,
        profile: true,
      });
      assert.equal(rollback.status, 200, await rollback.clone().text());
      const rollbackBody = await rollback.json();
      assert.equal(rollbackBody.profile.workspace_pins_only, 'not_pins');
      row = await durableRow(pool, owner.ownerKey);
      assert.equal(row.ws.has_catalog, true);
      assert.equal(row.ws.has_pins, false);
      assert.equal(row.ws.workspace_storage, null);
      assert.equal(JSON.stringify(row.garage.catalog_cache) === '{}', false);
      const afterRollback = await (await fetch(`${api.base}/workspace`, {headers: {cookie: owner.cookie}})).json();
      assert.equal(afterRollback.state.catalogViews.a9[VENOM_ID].raw.star_profiles[5].stats.nitro, 41.09);
      assert.equal(Object.hasOwn(afterRollback.state, 'workspace_storage'), false);

      const {rows: pointers} = await pool.query(`SELECT count(*)::int AS n FROM evo_reference_pointers`);
      assert.equal(pointers[0].n, 0);
    } finally {
      await api.stop();
    }
  });
});

test('integration: flag off keeps embedded trees and rejects a catalog-less pins body', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
  timeout: 120_000,
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = venomTree('asec', 41.77);
    const a9Body = venomTree('a9garage', 41.77);
    const asec = await registerTree(pool, schema, 'asec', 'i5-off-asec', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'i5-off-a9', a9Body);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'i5-off-asec',
      a9Version: 'i5-off-a9',
    });
    const dual = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [car(1)],
      imports: [{at: '2026-12-16T00:00:00.000Z', source: {kind: 'fixture'}}],
      catalog: views.merged,
      catalogViews: views,
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      meta: {policy: 'merged_strict'},
    };
    const api = await startApi(schema, {GL_DROP_DURABLE_CATALOG_MIRROR: 'false', GL_PERSONAL_STORE: 'dual'});
    try {
      const owner = await createOwner(api.base);
      const pinsOnly = {...dual};
      delete pinsOnly.catalog;
      delete pinsOnly.catalogViews;
      const rejected = await put(api.base, owner, {revision: 0, state: pinsOnly});
      assert.equal(rejected.status, 400);
      assert.match(await rejected.text(), /Invalid backup/);
      const created = await put(api.base, owner, {revision: 0, state: dual, profile: true});
      assert.equal(created.status, 200, await created.clone().text());
      const body = await created.json();
      assert.equal(body.profile.workspace_pins_only, 'disabled');
      assert.equal(body.profile.catalog_mirror, 'disabled');
      const row = await durableRow(pool, owner.ownerKey);
      assert.equal(row.ws.has_catalog, true);
      assert.equal(row.ws.has_views, true);
      assert.equal(row.ws.has_pins, true);
    } finally {
      await api.stop();
    }
  });
});

test('integration: stacking both flags refuses to boot', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
  timeout: 30_000,
}, async () => {
  const db = await createIsolatedSchema();
  try {
    await assert.rejects(
      () => startApi(db.schema, {
        GL_WORKSPACE_PINS_ONLY: 'true',
        GL_DROP_DURABLE_CATALOG_MIRROR: 'true',
      }),
      /cannot be combined|PINS_ONLY_STACKED_WITH_CATALOG_MIRROR/,
    );
  } finally {
    await db.drop();
  }
});

test('integration: exact-owner allowlist converts frozen owner; wrong allowlist refused; rollback re-embeds', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
  timeout: 120_000,
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = venomTree('asec', 41.77);
    const a9Body = venomTree('a9garage', 41.77);
    const asec = await registerTree(pool, schema, 'asec', 'i5-allow-asec', asecBody);
    const a9 = await registerTree(pool, schema, 'a9garage', 'i5-allow-a9', a9Body);
    const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
      asecReleaseId: asec.release_id,
      a9ReleaseId: a9.release_id,
      asecVersion: 'i5-allow-asec',
      a9Version: 'i5-allow-a9',
    });
    const dual = {
      schema: 'garageledger-1',
      workspace_storage: 'pins-v1',
      cars: [car(1)],
      imports: [{at: '2026-12-16T00:00:00.000Z', source: {kind: 'fixture'}}],
      catalog: views.merged,
      catalogViews: views,
      reference_pins: {
        asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
        a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
        merged_policy: {id: 'merged_strict', version: 1},
      },
      catalog_overlays: {},
      meta: {policy: 'merged_strict'},
    };

    const missingAuth = await savePersonalState(pool, FROZEN_OWNER, 0, dual, 'dual', {
      workspacePinsOnly: true,
      profile: true,
    });
    assert.equal(missingAuth.workspacePinsOnly, 'refused');
    assert.equal((await durableRow(pool, FROZEN_OWNER)).ws.has_catalog, true);

    const wrongAllow = await savePersonalState(pool, FROZEN_OWNER, missingAuth.revision, dual, 'dual', {
      workspacePinsOnly: true,
      pinsOnlyAllowOwner: 'account:00000000-0000-4000-8000-000000000000',
      profile: true,
    });
    assert.equal(wrongAllow.workspacePinsOnly, 'refused');

    const converted = await savePersonalState(pool, FROZEN_OWNER, wrongAllow.revision, dual, 'dual', {
      workspacePinsOnly: true,
      pinsOnlyAllowOwner: FROZEN_OWNER,
      profile: true,
    });
    assert.equal(converted.workspacePinsOnly, 'pins_only');
    let row = await durableRow(pool, FROZEN_OWNER);
    assert.equal(row.ws.has_catalog, false);
    assert.equal(row.ws.has_pins, true);
    assert.equal(row.ws.workspace_storage, 'pins-v1');

    await assert.rejects(
      () => savePersonalState(pool, FROZEN_OWNER, '0', dual, 'dual', {
        workspacePinsOnly: true,
        pinsOnlyAllowOwner: FROZEN_OWNER,
      }),
      (error) => error.code === 'REVISION_CONFLICT',
    );

    const legacy = {
      schema: 'garageledger-1',
      cars: dual.cars,
      imports: dual.imports,
      meta: dual.meta,
      catalog: dual.catalog,
      catalogViews: dual.catalogViews,
    };
    const rolled = await savePersonalState(pool, FROZEN_OWNER, converted.revision, legacy, 'dual', {
      workspacePinsOnly: true,
      pinsOnlyAllowOwner: FROZEN_OWNER,
      profile: true,
    });
    assert.equal(rolled.workspacePinsOnly, 'not_pins');
    row = await durableRow(pool, FROZEN_OWNER);
    assert.equal(row.ws.has_catalog, true);
    assert.equal(row.ws.has_pins, false);
    assert.equal(row.ws.workspace_storage, null);

    const unrelated = await savePersonalState(pool, 'tw5126', 0, dual, 'jsonb', {
      workspacePinsOnly: true,
      pinsOnlyAllowOwner: FROZEN_OWNER,
      profile: true,
    });
    assert.equal(unrelated.workspacePinsOnly, 'refused');
    const {rows: [tw]} = await pool.query(
      `SELECT (state ? 'catalog') AS has_catalog FROM workspaces WHERE id = 'tw5126'`,
    );
    assert.equal(tw.has_catalog, true);
  });
});
