import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildCatalogViews, selectCatalog} from '../src/catalog-policy.js';
import {recordBlueprintInventory} from '../src/blueprint-inventory.js';
import {parseTrackerCardText} from '../src/tracker-display-parse.js';
import {empty, ingest} from '../src/model.js';

const id = 'ford-gt';
const bp = {unlock: 30, star2: 18, star3: 24, star4: 36};
const text = '35 / 18 / 24 / 36 (113)';
const doc = (provider, version, fields = {}) => ({
  provider, version, cars: [{car_id: id, max_stars: 4, name: 'Ford GT', ...fields}],
});
const asecDoc = doc('asec', 'new', {raw_provider: {bp_patterns: bp}, stock_stats: {rank: 901}});
const a9Doc = doc('a9garage-details', 'new', {blueprint_schedule: {
  raw: {a9: {bp_string: '30 / 18 / 24 / 36', bp_patterns: bp, bp_total: 108}},
}});

function workspace() {
  const views = buildCatalogViews(doc('asec', 'old', {stock_stats: {rank: 900}}), doc('a9garage-details', 'old'));
  const state = ingest(empty(), {a9garage_export: 1, cars: [{carId: id, car: 'Ford GT', locked: false, star: 4}]});
  Object.assign(state.cars[0], {
    displayCapture: {source: 'website_display_unverified', raw: `Ford\nGT\nBPS :\n${text}\nTOP SPEED (MPH)`},
    quickCandidate: {release: views.asec[id].release_id, revision: 0, stats: {rank: 900}, calculation_policy_release: 'asec:old'},
    costCandidate: {release: 'older', revision: 3}, revision: 4,
  });
  return {...state, catalog: structuredClone(views.merged), catalogViews: views};
}

// Exercise the actual offline backup -> controlled refresh -> backup import path.
function refresh(t, state, asec = asecDoc, a9 = a9Doc) {
  const dir = mkdtempSync(join(tmpdir(), 'garageledger-bp-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const paths = ['saved', 'asec', 'a9', 'result'].map(name => join(dir, `${name}.json`));
  [state, asec, a9].forEach((json, i) => writeFileSync(paths[i], JSON.stringify(json)));
  execFileSync(process.execPath, [
    fileURLToPath(new URL('../tools/refresh_catalog_blueprints.mjs', import.meta.url)), ...paths,
  ], {stdio: 'pipe'});
  assert.deepEqual(JSON.parse(readFileSync(paths[0], 'utf8')), state);
  return ingest(empty(), JSON.parse(readFileSync(paths[3], 'utf8')));
}

test('tracker BPS parser accepts next-line observations but never consumes the next section', () => {
  assert.equal(parseTrackerCardText(`BPS :\r\n${text}\r\nRANK`).bps, text);
  assert.equal(parseTrackerCardText(`BPS: ${text}\nRANK`).bps, text);
  assert.equal(parseTrackerCardText('BPS :\nTOP SPEED (MPH)\n200').bps, null);
});

test('saved catalog and views gain only BP fields: release and revision on candidates and references are unchanged', t => {
  const before = workspace();
  before.cars[0] = recordBlueprintInventory(before.cars[0], {balance: 0, keyOwned: false});
  const saved = refresh(t, before);
  for (const [view, map] of Object.entries({default: saved.catalog, ...saved.catalogViews})) {
    const ref = map[id];
    const schedule = ref.raw.blueprint_schedule;
    assert.ok(schedule, `${view} retained a schedule`);
    assert.equal(schedule.transitions[2], 18);
    if (view === 'merged' || view === 'default') {
      assert.deepEqual(schedule.unlock, {kind: 'unknown'});
      assert.deepEqual(schedule.conflicts.map(c => c.path), ['unlock']);
      assert.deepEqual(schedule.conflicts[0].sources, ['asec', 'a9', 'tracker']);
      assert.deepEqual(schedule.raw.tracker, {scheduleText: text, total: 113});
      assert.equal(schedule.raw.a9.bp_total, 108);
      assert.equal(schedule.totalBp, null);
    } else {
      assert.deepEqual(schedule.provenance.sources, [view]);
      assert.deepEqual(schedule.unlock, {kind: 'bp', cost: 30});
      assert.equal(schedule.totalBp, 108);
    }
    assert.ok(schedule.provenance.releaseIds.every(release => release.endsWith(':new')));
  }
  assert.deepEqual(refresh(t, saved), saved, 'retrying after a backup round-trip is idempotent');
  for (const map of [saved.catalog, ...Object.values(saved.catalogViews)]) delete map[id].raw.blueprint_schedule;
  assert.deepEqual(saved, before);
});

test('legacy catalog without policy views can be refreshed without introducing new calculation releases', t => {
  const before = workspace();
  delete before.catalogViews;
  const saved = refresh(t, before);
  assert.equal(saved.catalogViews, undefined);
  assert.equal(selectCatalog(saved.catalog, saved.catalogViews)[id].raw.blueprint_schedule.transitions[4], 36);
  assert.deepEqual(saved.cars, before.cars);
});

test('BP refresh rejects incompatible max stars and never mixes up provider policies', t => {
  const before = workspace();
  before.catalog[id].max_stars = 5;
  assert.throws(() => refresh(t, before), /max.stars.*ford-gt/i);
  assert.throws(() => refresh(t, workspace(), a9Doc, asecDoc), /provider/i);
});

test('a pre-retention A9 details document must be regenerated offline, not reported as refreshed', t => {
  const missing = doc('a9garage-details', 'old', {raw_provider: {upg_cost: {}}});
  assert.throws(() => refresh(t, workspace(), asecDoc, missing), /no blueprint.*a9garage-details/i);
});

test('an incomplete repeat refresh cannot silently erase previously retained A9 evidence on a car', t => {
  const saved = refresh(t, workspace());
  const partial = structuredClone(a9Doc);
  partial.cars[0].car_id = 'another-car';
  assert.throws(() => refresh(t, saved, asecDoc, partial), /missing.*a9.*ford-gt/i);
});

for (const [source, field] of [['asec', 'bp_patterns'], ['a9', 'bp_patterns'], ['a9', 'bp_string']]) {
  test(`omitting a disputed slot from ${source}.${field} on repeat refresh cannot publish the other value`, t => {
    const before = workspace();
    delete before.cars[0].displayCapture;
    const asec = structuredClone(asecDoc);
    const a9 = structuredClone(a9Doc);
    const input = source === 'asec' ? asec.cars[0].raw_provider : a9.cars[0].blueprint_schedule.raw.a9;
    if (field === 'bp_string') input.bp_string = '30 / 20 / 24 / 36';
    else input.bp_patterns.star2 = 20;
    const saved = refresh(t, before, asec, a9);
    const disputed = saved.catalog[id].raw.blueprint_schedule;
    assert.deepEqual(disputed.conflicts.map(c => c.path), ['star2']);
    assert.equal(disputed.totalBp, null);

    if (field === 'bp_string') input.bp_string = '30 / / 24 / 36';
    else delete input.bp_patterns.star2;
    assert.throws(() => refresh(t, saved, asec, a9), new RegExp(`missing.*${source}\\.${field}.*star2.*ford-gt`, 'i'));

    // A complete correction supplies the slot rather than erasing it.
    const corrected = refresh(t, saved);
    assert.equal(corrected.catalog[id].raw.blueprint_schedule.totalBp, 108);
  });
}

test('zero without KEY cannot replace a previously observed unlock cost and resolve its dispute', t => {
  const before = workspace();
  delete before.cars[0].displayCapture;
  const asec = structuredClone(asecDoc);
  asec.cars[0].raw_provider.bp_patterns.unlock = 35;
  const saved = refresh(t, before, asec);
  assert.deepEqual(saved.catalog[id].raw.blueprint_schedule.conflicts.map(c => c.path), ['unlock']);
  asec.cars[0].raw_provider.bp_patterns.unlock = 0;
  assert.throws(() => refresh(t, saved, asec), /missing.*asec\.bp_patterns\.unlock.*ford-gt/i);
});

test('a saved strict max-star conflict still blocks BP overlay when the incoming releases agree', t => {
  const before = workspace();
  const savedViews = buildCatalogViews(doc('asec', 'old'), doc('a9garage-details', 'old', {max_stars: 5}));
  const strict = savedViews.merged[id];
  assert.equal(strict.max_stars, null);
  assert.deepEqual(strict.raw.conflicts.map(c => c.path), ['max_stars']);
  before.catalog = savedViews.merged;
  delete before.catalogViews;
  delete before.cars[0].displayCapture;
  assert.throws(() => refresh(t, before), /max.stars.*ford-gt \(merged\)/i);
});
