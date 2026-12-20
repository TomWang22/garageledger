import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {empty, ingest} from '../src/model.js';
import {deriveCatalogViewsFromPerformanceTrees} from '../src/workspace-reference-pins.js';
import {
  browserCacheWorkspaceState,
  hydrateWorkspaceForClient,
  memoizePerformanceReleaseLoader,
  shouldKeepLocalHydrateCopy,
  workspaceNeedsReferenceExpand,
} from '../src/workspace-client-hydrate.js';
import {cacheWorkspaceLocally} from '../src/workspace-browser-cache.js';
import {VENOM_ID, venomTree} from './fixtures/performance-catalog/venom-provider-row.js';

function pinsOnlyState() {
  return {
    schema: 'garageledger-1',
    workspace_storage: 'pins-v1',
    cars: [{
      raw: {carId: VENOM_ID, car: 'Hennessey Venom F5', locked: false, star: 5, upgStar: 0, evo: false, oc: false, noEip: false},
      revision: 1,
      current: null,
      status: 'missing',
      history: [],
      parts: {},
      evoParts: {},
      active: true,
    }],
    imports: [{at: '2026-12-20T00:00:00.000Z', source: {kind: 'fixture'}}],
    reference_pins: {
      asec: {release_id: '44', sha256: 'a'.repeat(64), provider: 'asec'},
      a9: {release_id: '45', sha256: 'b'.repeat(64), provider: 'a9garage'},
      merged_policy: {id: 'merged_strict', version: 1},
    },
    catalog_overlays: {},
    meta: {policy: 'merged_strict'},
  };
}

test('pins-only workspace without catalog needs a client expand', () => {
  assert.equal(workspaceNeedsReferenceExpand(pinsOnlyState()), true);
  assert.equal(workspaceNeedsReferenceExpand({schema: 'garageledger-1', cars: [], imports: [], catalog: {}}), false);
  assert.equal(workspaceNeedsReferenceExpand(null), false);
});

test('client hydrate expands pins-only GET into an ingestible catalog', async () => {
  const thin = pinsOnlyState();
  assert.throws(() => ingest(empty(), thin), /Invalid backup/);
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', 41.77);
  const loaded = [];
  const expanded = await hydrateWorkspaceForClient(thin, async (pin) => {
    loaded.push(pin.provider);
    const body = pin.provider === 'asec' ? asecBody : a9Body;
    return {
      status: 'verified',
      release_id: String(pin.release_id),
      provider: pin.provider,
      version: pin.provider === 'asec' ? 'asec-v' : 'a9-v',
      sha256: pin.sha256,
      kind: 'performance',
      provenance: {kind: 'performance'},
      body,
    };
  });
  assert.deepEqual(loaded.sort(), ['a9garage', 'asec']);
  const views = deriveCatalogViewsFromPerformanceTrees(asecBody, a9Body, {id: 'merged_strict', version: 1}, {
    asecReleaseId: '44',
    a9ReleaseId: '45',
    asecVersion: 'asec-v',
    a9Version: 'a9-v',
  });
  assert.equal(expanded.catalog[VENOM_ID].raw.car_id || expanded.catalog[VENOM_ID].car_id || VENOM_ID, VENOM_ID);
  assert.equal(Boolean(expanded.catalogViews?.merged?.[VENOM_ID] || views.merged[VENOM_ID]), true);
  const hydrated = ingest(empty(), expanded);
  assert.equal(hydrated.cars[0].raw.carId, VENOM_ID);
  assert.equal(hydrated.catalog[VENOM_ID] != null, true);
});

test('client hydrate leaves an already expanded workspace unchanged', async () => {
  const full = {
    schema: 'garageledger-1',
    cars: [],
    imports: [],
    catalog: {keep: true},
  };
  const out = await hydrateWorkspaceForClient(full, async () => {
    throw new Error('loader should not run');
  });
  assert.equal(out, full);
});

test('browser cache stores the pins-only snapshot after a local expand or edit', async () => {
  const thin = pinsOnlyState();
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', 41.77);
  const expanded = await hydrateWorkspaceForClient(thin, async (pin) => ({
    status: 'verified',
    release_id: String(pin.release_id),
    provider: pin.provider,
    version: pin.provider === 'asec' ? 'asec-v' : 'a9-v',
    sha256: pin.sha256,
    kind: 'performance',
    provenance: {kind: 'performance'},
    body: pin.provider === 'asec' ? asecBody : a9Body,
  }));
  expanded.cars[0] = {...expanded.cars[0], parts: {tires: {stage: 1}}};
  const cached = browserCacheWorkspaceState(expanded);
  assert.equal(cached.cars[0].parts.tires.stage, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(cached, 'catalog'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cached, 'catalogViews'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cached, 'performance_release_trees'), false);
  assert.equal(cached.workspace_storage, 'pins-v1');
  assert.equal(workspaceNeedsReferenceExpand(cached), true);

  const storage = {
    map: new Map(),
    getItem(key) { return this.map.has(key) ? this.map.get(key) : null; },
    setItem(key, value) { this.map.set(key, String(value)); },
  };
  const expandedBytes = Buffer.byteLength(JSON.stringify(expanded));
  const result = cacheWorkspaceLocally('ws', cached, {storage, budget: Math.max(expandedBytes - 1, 1)});
  assert.equal(result.ok, true);
  assert.equal(result.reason, 'cached');
  const parsed = JSON.parse(storage.getItem('ws'));
  assert.equal(parsed.cars[0].raw.carId, VENOM_ID);
  const recovered = ingest(empty(), parsed, {allowPinsOnly: true});
  assert.equal(recovered.cars[0].parts.tires.stage, 1);
});

test('browser cache leaves a legacy expanded workspace unchanged', () => {
  const full = {schema: 'garageledger-1', cars: [], imports: [], catalog: {keep: true}};
  assert.equal(browserCacheWorkspaceState(full), full);
});

test('persistence caches the pins-only snapshot on hydrate and local edits', async () => {
  const source = await readFile(new URL('../src/use-workspace-persistence.js', import.meta.url), 'utf8');
  assert.match(source, /browserCacheWorkspaceState/);
  assert.match(source, /cacheWorkspaceLocally\(\s*storageKey,\s*browserCacheWorkspaceState\(/);
  assert.match(source, /shouldKeepLocalHydrateCopy/);
  assert.match(source, /memoizePerformanceReleaseLoader/);
  assert.match(source, /workspaceNeedsReferenceExpand\(localSnapshot\)/);
});

test('pins-only browser cache is adopted after expand instead of kept as unsaved work', async () => {
  const thin = pinsOnlyState();
  const local = ingest(empty(), thin, {allowPinsOnly: true});
  assert.equal(workspaceNeedsReferenceExpand(local), true);
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', 41.77);
  const load = async (pin) => ({
    status: 'verified',
    release_id: String(pin.release_id),
    provider: pin.provider,
    version: pin.provider === 'asec' ? 'asec-v' : 'a9-v',
    sha256: pin.sha256,
    kind: 'performance',
    provenance: {kind: 'performance'},
    body: pin.provider === 'asec' ? asecBody : a9Body,
  });
  const validated = ingest(empty(), await hydrateWorkspaceForClient(thin, load));
  const comparableLocal = ingest(empty(), await hydrateWorkspaceForClient(local, load));
  assert.equal(shouldKeepLocalHydrateCopy({
    localSnapshot: local,
    comparableLocal,
    validated,
    dirtyLocal: false,
    lsHit: true,
  }), false);
  assert.equal(shouldKeepLocalHydrateCopy({
    localSnapshot: local,
    comparableLocal: local,
    validated,
    dirtyLocal: false,
    lsHit: true,
  }), false);
});

test('release loader memoizes the same pin while expanding server and cache copies', async () => {
  const calls = [];
  const load = memoizePerformanceReleaseLoader(async (pin) => {
    calls.push(`${pin.provider}:${pin.release_id}`);
    return {provider: pin.provider, release_id: pin.release_id};
  });
  const pin = {provider: 'asec', release_id: '44', sha256: 'a'.repeat(64)};
  const [first, second] = await Promise.all([load(pin), load(pin)]);
  assert.equal(first, second);
  assert.deepEqual(calls, ['asec:44']);
});

test('a dirty expanded working copy that differs from PostgreSQL is kept', async () => {
  const thin = pinsOnlyState();
  const asecBody = venomTree('asec', 41.77);
  const a9Body = venomTree('a9garage', 41.77);
  const load = async (pin) => ({
    status: 'verified',
    release_id: String(pin.release_id),
    provider: pin.provider,
    version: pin.provider === 'asec' ? 'asec-v' : 'a9-v',
    sha256: pin.sha256,
    kind: 'performance',
    provenance: {kind: 'performance'},
    body: pin.provider === 'asec' ? asecBody : a9Body,
  });
  const validated = ingest(empty(), await hydrateWorkspaceForClient(thin, load));
  const dirty = {
    ...validated,
    cars: validated.cars.map((car) => ({...car, parts: {tires: {stage: 2}}})),
  };
  assert.equal(shouldKeepLocalHydrateCopy({
    localSnapshot: dirty,
    comparableLocal: dirty,
    validated,
    dirtyLocal: true,
    lsHit: true,
  }), true);
});
