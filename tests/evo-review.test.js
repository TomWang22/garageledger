/**
 * Stage D6: Import & Review surfaces unresolved historical EVO flags and
 * catalog capability conflicts without reinterpreting imported headlines.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {evoReviewItems, evoReviewIssueText} from '../src/evo-review.js';
import {
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  shelbyCar,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
  shelbyReference,
} from './helpers/evo-shelby-fixture.js';

const index = shelbyEvoIndex();
const lookup = (carId) => index[carId] ?? null;

function catalog(extra = {}) {
  return {[SHELBY_ID]: shelbyReference(), ...extra};
}

function kinds(item) {
  return item.issues.map((issue) => issue.kind).sort();
}

test('historical flag without saved EVO configuration is unresolved and mapped when indexed', () => {
  const items = evoReviewItems([shelbyCar({evoConfiguration: null})], catalog(), {lookup});
  assert.equal(items.length, 1);
  assert.deepEqual(kinds(items[0]), ['unresolved_historical_flag']);
  assert.equal(items[0].mapped, true);
  assert.match(items[0].importedRankNote, /historical headline/);
  assert.match(items[0].importedRankNote, /not evidence of equipped/);
});

test('saved complete EVO configuration resolves the historical flag', () => {
  assert.deepEqual(evoReviewItems([shelbyCar()], catalog(), {lookup}), []);
});

test('incomplete saved EVO Tuned is flagged for review', () => {
  const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({equipped: {...CAST_IRON_EQUIPPED, engine: null}})});
  const [item] = evoReviewItems([car], catalog(), {lookup});
  assert.deepEqual(kinds(item), ['evo_incomplete']);
});

test('capability conflicts: flag without capability, and index vs catalog disagreement', () => {
  const notCapable = {...shelbyReference(), evo_supported: false, raw: {...shelbyReference().raw, evo_supported: false}};
  const flagOnly = shelbyCar({evoConfiguration: null, raw: {carId: 'not-capable', car: 'Not capable'}});
  const disagree = shelbyCar({evoConfiguration: null, raw: {evo: false}});
  const items = evoReviewItems([flagOnly, disagree], catalog({'not-capable': notCapable, [SHELBY_ID]: notCapable}), {lookup});
  const byId = Object.fromEntries(items.map((item) => [item.carId, item]));
  assert.deepEqual(kinds(byId['not-capable']), ['flag_without_capability', 'unresolved_historical_flag']);
  assert.equal(byId['not-capable'].mapped, false);
  assert.deepEqual(kinds(byId[SHELBY_ID]), ['catalog_index_disagree']);
  assert.equal(byId[SHELBY_ID].importedRankNote, null);
});

test('no EVO flag and no conflicts → no review item', () => {
  const plain = shelbyCar({evoConfiguration: null, raw: {carId: 'plain', evo: false}});
  assert.deepEqual(evoReviewItems([plain], catalog({plain: shelbyReference()}), {lookup}), []);
});

test('issue text is player-facing', () => {
  for (const kind of ['unresolved_historical_flag', 'flag_without_capability', 'catalog_index_disagree', 'evo_incomplete']) {
    assert.doesNotMatch(evoReviewIssueText(kind), /_/);
  }
  assert.throws(() => evoReviewIssueText('nope'), /Unknown EVO review issue/);
});

test('Import & Review renders the EVO review tab with a Custom Build CTA', () => {
  const page = fs.readFileSync(new URL('../src/ImportReview.jsx', import.meta.url), 'utf8');
  assert.match(page, /'EVO review'/);
  assert.match(page, /evoReviewItems\(/);
  assert.match(page, /Review EVO in Custom Build/);
  assert.match(page, /onReviewEvo/);
  const main = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
  assert.match(main, /onReviewEvo=/);
  assert.match(main, /openEditId=/);
  const collection = fs.readFileSync(new URL('../src/CollectionPage.jsx', import.meta.url), 'utf8');
  assert.match(collection, /openEditId/);
});
