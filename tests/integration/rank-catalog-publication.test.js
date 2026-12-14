/**
 * Disposable PG 5556 isolated schema: a9garage-rank publish-without-activate,
 * pointer activate/deactivate/rollback, authenticated rank lookup, and
 * isolation from EVO pointers / personal workspaces. Synthetic fixtures only.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import {
  RankCatalogError,
  activateRankRelease,
  deactivateRankRelease,
  listRankReleases,
  publishRankRelease,
  rankReleaseSha256,
  rollbackRankRelease,
} from '../../server/rank-catalog-store.mjs';
import {BOOTSTRAP_TOKEN, createIsolatedSchema, startApi} from '../helpers/local-account-fixture.js';
import {RANK_RELEASE_PROVIDER} from '../../src/rank-catalog-release.js';
import {calculateReferenceRank, installedFromParts} from '../../src/reference-rank.js';
import {empty} from '../../src/model.js';

const enabled = !!process.env.GL_DB_PASSWORD && Number(process.env.GL_DB_PORT) === 5556;

function syntheticRankDoc(version = 'fixture-rank-v1') {
  const stages = Array.from({length: 12}, () => [1, 2, 1, 1]);
  return {
    provider: RANK_RELEASE_PROVIDER,
    version,
    source_url: 'https://example.test/fixture-rank',
    reuse_authorized: true,
    redistribution_authorized: false,
    cars: [{
      car_id: 'fixture-rank-car',
      name: 'Fixture Rank Car',
      provider_car_id: 999001,
      class: 'S',
      max_stars: 5,
      stock_stats: {rank: 1000, top_speed_mph: 200, acceleration: 50, handling: 40, nitro: 30},
      max_stats: {rank: 2000, top_speed_mph: 220, acceleration: 60, handling: 50, nitro: 40},
      rank_stages: stages,
      rank_effects: {
        top_speed: {common: 1, rare: 2, epic: 3},
        acceleration: {common: 1, rare: 2, epic: 3},
        handling: {common: 1, rare: 2, epic: 3},
        nitro: {common: 1, rare: 2, epic: 3},
      },
      rank_reference: {
        top_speed: {
          common: {value: 1, provenance: 'fixture', rank_validated: false},
          rare: {value: 2, provenance: 'fixture', rank_validated: false},
          epic: {value: 3, provenance: 'fixture', rank_validated: false},
        },
      },
      star_profiles: Object.fromEntries([1, 2, 3, 4, 5].map((star) => [star, {
        stage: star === 5 ? 12 : star * 2,
        common: {top_speed: star, acceleration: star, handling: star, nitro: star},
        rare: {top_speed: Math.max(0, star - 1), acceleration: Math.max(0, star - 1), handling: Math.max(0, star - 1), nitro: Math.max(0, star - 1)},
        epic: {top_speed: star === 5 ? 2 : 0, acceleration: star === 5 ? 2 : 0, handling: star === 5 ? 2 : 0, nitro: star === 5 ? 2 : 0},
        stats: star === 5
          ? {rank: 1600, top_speed_mph: 210, acceleration: 55, handling: 45, nitro: 35}
          : null,
      }])),
    }],
  };
}

async function withRankSchema(fn) {
  const db = await createIsolatedSchema();
  try {
    await db.pool.query(readFileSync(new URL('../../db/006_evo_catalog_publication.sql', import.meta.url), 'utf8'));
    await db.pool.query(readFileSync(new URL('../../db/007_evo_pointer_deactivate.sql', import.meta.url), 'utf8'));
    await db.pool.query(readFileSync(new URL('../../db/008_rank_reference_publication.sql', import.meta.url), 'utf8'));
    await fn(db);
  } finally {
    await db.drop();
  }
}

async function publicPointers() {
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port: Number(process.env.GL_DB_PORT),
    database: 'garageledger',
    user: 'garageledger',
    password: process.env.GL_DB_PASSWORD,
    options: '-c search_path=public',
  });
  try {
    const {rows: [table]} = await pool.query(
      `SELECT to_regclass('public.evo_reference_pointers') AS reg`);
    let pointers = null;
    if (table.reg) {
      const {rows} = await pool.query(
        `SELECT provider, release_id::text AS release_id FROM evo_reference_pointers ORDER BY provider`);
      pointers = rows;
    }
    const {rows: [c]} = await pool.query(
      `SELECT count(*)::int AS n FROM catalog_releases WHERE provider = $1`, [RANK_RELEASE_PROVIDER]);
    return {pointers, a9garage_rank: c.n, evo_table_present: Boolean(table.reg)};
  } finally {
    await pool.end();
  }
}

test('rank releases publish inactive, activate, auth gate, deactivate, rollback', {
  skip: !enabled && 'Requires GL_DB_PASSWORD and GL_DB_PORT=5556',
}, async () => {
  const beforePublic = await publicPointers();
  // Operator 5556 has activated 42/43; CI public schema may lack EVO migrations.
  if (beforePublic.evo_table_present && beforePublic.pointers?.length) {
    assert.deepEqual(
      Object.fromEntries(beforePublic.pointers.map((p) => [p.provider, p.release_id])),
      {'a9garage-evo': '43', 'asec-evo': '42'},
    );
  }
  assert.equal(beforePublic.a9garage_rank, 0);

  await withRankSchema(async (db) => {
    const client = await db.pool.connect();
    const api = await startApi(db.schema);
    try {
      const v1 = syntheticRankDoc('fixture-rank-v1');
      const v2 = syntheticRankDoc('fixture-rank-v2');
      v2.cars[0].rank_effects.top_speed.epic = 4;

      assert.equal((await listRankReleases(client)).activated, false);

      const first = await publishRankRelease(client, v1, {
        publishedBy: 'rank-test', reuseAttestation: true,
      });
      assert.equal(first.status, 'published');
      assert.equal(first.sha256, rankReleaseSha256(v1));
      assert.equal((await listRankReleases(client)).activated, false);
      assert.equal((await listRankReleases(client)).releases.length, 1);

      const again = await publishRankRelease(client, v1, {
        publishedBy: 'rank-test', reuseAttestation: true,
      });
      assert.equal(again.status, 'already_published');

      await assert.rejects(
        () => publishRankRelease(client, {...v1, redistribution_authorized: true}, {
          publishedBy: 'rank-test', reuseAttestation: true,
        }),
        (e) => e instanceof RankCatalogError && e.code === 'redistribution_forbidden',
      );

      const second = await publishRankRelease(client, v2, {
        publishedBy: 'rank-test', reuseAttestation: true,
      });
      assert.equal(second.status, 'published');

      const byId = (catalog, id) => (Array.isArray(catalog) ? catalog : []).find((c) => c.car_id === id);

      // Unauthenticated /catalog omits a9garage-rank even after publish.
      const publicCatalog = await (await fetch(`${api.base}/catalog`)).json();
      assert.equal(byId(publicCatalog, 'fixture-rank-car'), undefined);

      const denied = await fetch(`${api.base}/catalog/rank-reference`);
      assert.equal(denied.status, 401);

      // Bootstrap disposable owner for authenticated lookup.
      const username = `rank_${randomBytes(4).toString('hex')}`;
      const password = randomBytes(16).toString('hex');
      const boot = await fetch(`${api.base}/auth/bootstrap`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username, password, bootstrapToken: BOOTSTRAP_TOKEN}),
      });
      assert.equal(boot.status, 201);
      const cookie = (boot.headers.getSetCookie?.() || [])[0]?.split(';')[0]
        || boot.headers.get('set-cookie')?.split(';')[0];
      assert.ok(cookie);

      const inactiveAuth = await (await fetch(`${api.base}/catalog/rank-reference`, {
        headers: {Cookie: cookie},
      })).json();
      assert.equal(inactiveAuth.status, 'inactive');
      assert.equal(byId(inactiveAuth.catalog, 'fixture-rank-car'), undefined);

      const act1 = await activateRankRelease(client, {releaseId: first.release_id, actor: 'rank-test'});
      assert.equal(act1.status, 'activated');

      const activeAuth = await (await fetch(`${api.base}/catalog/rank-reference`, {
        headers: {Cookie: cookie},
      })).json();
      assert.equal(activeAuth.status, 'ok');
      assert.equal(activeAuth.release_id, first.release_id);
      const activeCar = byId(activeAuth.catalog, 'fixture-rank-car');
      assert.ok(activeCar);
      assert.ok(activeCar.raw?.rank_stages);
      assert.equal(activeCar.raw?.rank_reference?.top_speed?.epic?.rank_validated, false);

      // Pin bypass forbidden.
      assert.equal((await fetch(`${api.base}/catalog/rank-reference?release_id=${second.release_id}`, {
        headers: {Cookie: cookie},
      })).status, 400);
      assert.equal((await fetch(`${api.base}/catalog?a9garage_rank_release=${first.release_id}`)).status, 400);

      // Still absent from public /catalog while activated.
      assert.equal(byId(await (await fetch(`${api.base}/catalog`)).json(), 'fixture-rank-car'), undefined);

      const deact = await deactivateRankRelease(client, {actor: 'rank-test'});
      assert.equal(deact.status, 'deactivated');
      assert.equal((await listRankReleases(client)).activated, false);
      assert.equal((await listRankReleases(client)).releases.length, 2);

      await activateRankRelease(client, {releaseId: first.release_id, actor: 'rank-test'});
      await activateRankRelease(client, {releaseId: second.release_id, actor: 'rank-test'});
      const rolled = await rollbackRankRelease(client, {actor: 'rank-test'});
      assert.equal(rolled.status, 'rolled_back');
      assert.equal(rolled.release.release_id, first.release_id);

      const {rows: events} = await client.query(
        `SELECT action FROM rank_reference_pointer_events WHERE provider = $1 ORDER BY id`,
        [RANK_RELEASE_PROVIDER],
      );
      assert.deepEqual(events.map((e) => e.action), [
        'activate', 'deactivate', 'activate', 'activate', 'rollback',
      ]);

      // Personal workspace revision unchanged by pointer ops.
      const me = await (await fetch(`${api.base}/auth/me`, {headers: {Cookie: cookie}})).json();
      const put = await fetch(`${api.base}/workspace`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          'X-CSRF-Token': me.csrfToken,
        },
        body: JSON.stringify({revision: 0, state: empty()}),
      });
      assert.equal(put.status, 200, await put.text());
      const beforeWs = await (await fetch(`${api.base}/workspace`, {headers: {Cookie: cookie}})).json();
      await deactivateRankRelease(client, {actor: 'rank-test'});
      await activateRankRelease(client, {releaseId: first.release_id, actor: 'rank-test'});
      const afterWs = await (await fetch(`${api.base}/workspace`, {headers: {Cookie: cookie}})).json();
      assert.equal(afterWs.revision, beforeWs.revision);

      // Calculator regression on synthetic rank tables.
      const parts = {
        top_speed: {stage: 12, common: 0, rare: 0, epic: 0},
        acceleration: {stage: 12, common: 0, rare: 0, epic: 0},
        handling: {stage: 12, common: 0, rare: 0, epic: 0},
        nitro: {stage: 12, common: 0, rare: 0, epic: 0},
      };
      const reloaded = await (await fetch(`${api.base}/catalog/rank-reference`, {
        headers: {Cookie: cookie},
      })).json();
      const carRef = byId(reloaded.catalog, 'fixture-rank-car');
      assert.ok(carRef);
      const result = calculateReferenceRank({
        reference: carRef,
        ownedStars: 5,
        installed: installedFromParts(parts),
      });
      assert.equal(result.status, 'calculated', JSON.stringify(result.reasons));
      assert.match(String(result.provenance?.model || result.model || ''), /additive_incremental_rk_pr/);
    } finally {
      client.release();
      await api.stop();
    }
  });

  const afterPublic = await publicPointers();
  assert.deepEqual(afterPublic.pointers, beforePublic.pointers);
  assert.equal(afterPublic.a9garage_rank, 0);
  assert.equal(afterPublic.evo_table_present, beforePublic.evo_table_present);
});

test('catalog.mjs refuses redistribution_authorized and a9garage-rank', async () => {
  const {spawnSync} = await import('node:child_process');
  const {writeFileSync, mkdtempSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'gl-cat-'));
  const redist = join(dir, 'redist.json');
  writeFileSync(redist, JSON.stringify({
    provider: 'fixture-provider',
    version: '1',
    source_url: 'https://example.test/',
    reuse_authorized: true,
    redistribution_authorized: true,
    cars: [{car_id: 'x', name: 'X'}],
  }));
  const a = spawnSync(process.execPath, ['tools/catalog.mjs', redist, '--publish'], {
    encoding: 'utf8',
    env: process.env,
  });
  assert.notEqual(a.status, 0);
  assert.match(a.stderr + a.stdout, /Fail closed|redistribution_authorized/);

  const rank = join(dir, 'rank.json');
  writeFileSync(rank, JSON.stringify({
    provider: 'a9garage-rank',
    version: '1',
    source_url: 'https://example.test/',
    reuse_authorized: true,
    redistribution_authorized: false,
    cars: [{car_id: 'x', name: 'X'}],
  }));
  const b = spawnSync(process.execPath, ['tools/catalog.mjs', rank, '--publish'], {
    encoding: 'utf8',
    env: process.env,
  });
  assert.notEqual(b.status, 0);
  assert.match(b.stderr + b.stdout, /rank-catalog-publish/);
});
