/**
 * Stage I4b — disposable 5556 smoke: shared expand on compacted + pins-only rows.
 * Never touches tw5126 / fdd44f8b / operator PG.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {expandDurableWorkspaceFromClient} from '../../server/expand-durable-workspace.mjs';
import {
  DISPOSABLE_PG_PORT,
  registerPerformanceCatalogRelease,
} from '../../server/performance-catalog-store.mjs';
import {backfillWorkspace, planNormalizedWrite} from '../../server/personal-store.mjs';
import {
  CATALOG_MIRROR_KEY,
  CATALOG_MIRROR_MARKER,
  compactCatalogMirror,
} from '../../src/catalog-mirror.js';
import {deriveCatalogViewsFromPerformanceTrees} from '../../src/workspace-reference-pins.js';
import {createIsolatedSchema} from '../helpers/local-account-fixture.js';
import {venomTree} from '../fixtures/performance-catalog/venom-provider-row.js';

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

test('I4b expandDurableWorkspaceFromClient: mirror + pins-only; backfill uses expanded catalog', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  await withPerfSchema(async ({pool, schema}) => {
    const asecBody = venomTree('asec', 41.77);
    const a9Body = venomTree('a9garage', 41.77);
    const client = await pool.connect();
    try {
      const asec = await registerPerformanceCatalogRelease(client, {
        provider: 'asec',
        version: 'i4b-asec',
        sourceUrl: 'fixture://i4b/asec',
        body: asecBody,
      }, disposableTarget(schema));
      const a9 = await registerPerformanceCatalogRelease(client, {
        provider: 'a9garage',
        version: 'i4b-a9',
        sourceUrl: 'fixture://i4b/a9',
        body: a9Body,
      }, disposableTarget(schema));
      const views = deriveCatalogViewsFromPerformanceTrees(
        asecBody,
        a9Body,
        {id: 'merged_strict', version: 1},
        {
          asecReleaseId: asec.release_id,
          a9ReleaseId: a9.release_id,
          asecVersion: 'i4b-asec',
          a9Version: 'i4b-a9',
        },
      );

      const full = {
        schema: 'garageledger-1',
        cars: [],
        imports: [],
        catalog: views.merged,
        catalogViews: views,
      };
      const {state: compact, outcome} = compactCatalogMirror(full);
      assert.equal(outcome, 'omitted');
      assert.deepEqual(compact[CATALOG_MIRROR_KEY], CATALOG_MIRROR_MARKER);
      assert.equal(Object.prototype.hasOwnProperty.call(compact, 'catalog'), false);

      const mirrorExpanded = await expandDurableWorkspaceFromClient(client, compact);
      assert.deepEqual(mirrorExpanded.catalog, views.merged);

      const pinsOnly = {
        schema: 'garageledger-1',
        workspace_storage: 'pins-v1',
        cars: [],
        imports: [],
        reference_pins: {
          asec: {release_id: asec.release_id, sha256: asec.sha256, provider: 'asec'},
          a9: {release_id: a9.release_id, sha256: a9.sha256, provider: 'a9garage'},
          merged_policy: {id: 'merged_strict', version: 1},
        },
      };
      const pinsExpanded = await expandDurableWorkspaceFromClient(client, pinsOnly);
      assert.ok(Object.keys(pinsExpanded.catalog).length > 0);
      assert.equal(pinsExpanded.catalog, pinsExpanded.catalogViews.merged);

      // Without expand, ingest rejects pins-only (no catalog). Expanded plan projects trees.
      assert.throws(() => planNormalizedWrite('i4b-pins-backfill', pinsOnly), /Invalid backup/);
      const expandedPlan = planNormalizedWrite('i4b-pins-backfill', pinsExpanded);
      assert.ok(Object.keys(expandedPlan.catalog_cache).length > 0);

      await client.query(
        `INSERT INTO workspaces(id, revision, state) VALUES ($1, 1, $2::jsonb)`,
        ['i4b-pins-backfill', pinsOnly],
      );
      const dry = await backfillWorkspace(client, 'i4b-pins-backfill', {dryRun: true});
      assert.equal(dry.status, 'succeeded');
      assert.equal(dry.report.workspaceRevision, 1);
      assert.equal(dry.dryRun, true);
    } finally {
      client.release();
    }
  });
});
