/**
 * Stage D5: Home / Analytics handle saved_build_evo_calculated safely and
 * distinguish capable / historical flag / unlock / equipped / calculable.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {clearSavedBuildResolutionCache} from '../src/saved-build-resolution.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {evoDisclosureTallies, overviewTallies} from '../src/overview-dashboard.js';
import {buildHomeTallies} from '../src/authenticated-home-cards.js';
import {performanceCategoryHint} from '../src/collection-source-taxonomy.js';
import {
  ALL_GATES_OFF,
  ALL_GATES_ON,
  CAST_IRON_EQUIPPED,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
  shelbyReference,
} from './helpers/evo-shelby-fixture.js';

function withIndex(fn) {
  setEvoReferenceIndex(shelbyEvoIndex());
  clearSavedBuildResolutionCache();
  try {
    return fn();
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
}

function garage() {
  const tuned = shelbyCar({evoConfiguration: shelbyEvoConfiguration({unlock: 'unlocked'})});
  const flagOnly = shelbyCar({evoConfiguration: null, raw: {carId: 'flag-only', car: 'Flag only'}});
  const partial = shelbyCar({
    evoConfiguration: shelbyEvoConfiguration({equipped: {...CAST_IRON_EQUIPPED, engine: null}}),
    raw: {carId: 'partial-evo', car: 'Partial EVO', evo: false},
  });
  const catalog = {
    ...shelbyCatalog(),
    'flag-only': {...shelbyReference(), car_id: 'flag-only', evo_supported: false, raw: {...shelbyReference().raw, evo_supported: false}},
    'partial-evo': {...shelbyReference(), car_id: 'partial-evo'},
  };
  return {cars: [tuned, flagOnly, partial], catalog};
}

test('overview tallies the EVO calculated category only when Home/Analytics gate is on', () => {
  withIndex(() => {
    const {cars, catalog} = garage();
    const on = overviewTallies({cars, catalog, evoGate: ALL_GATES_ON});
    assert.equal(on.performance.saved_build_evo_calculated, 1);
    assert.deepEqual(on.sourceDiagnostics, []);
    const off = overviewTallies({cars, catalog, evoGate: ALL_GATES_OFF});
    assert.equal(off.performance.saved_build_evo_calculated, 0);
    assert.deepEqual(off.sourceDiagnostics, []);
  });
});

test('EVO disclosure tallies distinguish capable / flag / unlock / equipped / calculable', () => {
  withIndex(() => {
    const {cars, catalog} = garage();
    const on = evoDisclosureTallies({cars, catalog, evoGate: ALL_GATES_ON});
    assert.equal(on.total, 3);
    assert.equal(on.capable, 2, 'index row or catalog evo_supported');
    assert.equal(on.historicalFlag, 2);
    assert.equal(on.unlocked, 1);
    assert.equal(on.active, 2);
    assert.equal(on.equipped, 1, 'complete equipped selections only');
    assert.equal(on.calculable, 1);
    const off = evoDisclosureTallies({cars, catalog, evoGate: ALL_GATES_OFF});
    assert.equal(off.calculable, 0);
    assert.equal(off.equipped, 1);
  });
});

test('Home tallies stay safe with an EVO calculated car', () => {
  withIndex(() => {
    const {cars, catalog} = garage();
    const home = buildHomeTallies({cars, catalog});
    assert.equal(home.autoTotal, 3);
    assert.ok(home.autoAvailable >= 0);
  });
});

test('EVO calculated hint no longer claims Stage D gating', () => {
  const hint = performanceCategoryHint('saved_build_evo_calculated');
  assert.match(hint, /EVO Tuned/);
  assert.doesNotMatch(hint, /until Stage D/);
});
