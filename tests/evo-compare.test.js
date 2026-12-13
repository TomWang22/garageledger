/**
 * Stage D3: Compare EVO disclosure through the shared workspace resolver.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {clearSavedBuildResolutionCache} from '../src/saved-build-resolution.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {resolveCompareSide} from '../src/compare-modes.js';
import {
  compareCardResolution,
  compareLayoutRow,
  compareProvenanceKind,
  evoDeltaDisclosure,
} from '../src/compare-resolution.js';
import {
  ALL_GATES_OFF,
  ALL_GATES_ON,
  SHELBY_ID,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoIndex,
  shelbyReference,
} from './helpers/evo-shelby-fixture.js';

const STANDARD_ID = 'synthetic-standard-twin';

function catalog() {
  return {...shelbyCatalog(), [STANDARD_ID]: {...shelbyReference(), car_id: STANDARD_ID}};
}

function standardTwin() {
  const car = shelbyCar({evoConfiguration: null, raw: {carId: STANDARD_ID, car: 'Standard twin', evo: false}});
  return car;
}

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

test('provenance kinds distinguish EVO calculated, calculated, estimates, imports, and references', () => {
  const cases = {
    saved_build_evo_calculated: 'evo_calculated',
    saved_build_calculated: 'calculated',
    calculated: 'calculated',
    installed_calculation: 'calculated',
    reference_endpoint: 'calculated',
    saved_build_estimated: 'estimated',
    reference_estimate: 'estimated',
    tracker: 'imported',
    manual: 'manual',
    verified: 'verified',
    reference_stock: 'reference',
    reference_gold_max: 'reference',
    reference: 'reference',
    mixed: 'mixed',
    unavailable: 'unavailable',
    something_new: 'unavailable',
  };
  for (const [source, kind] of Object.entries(cases)) {
    assert.equal(compareProvenanceKind({source}), kind, source);
  }
});

test('Compare gate on: Auto card shows EVO tuned stats with gold-max vs tuned signed deltas', () => {
  withIndex(() => {
    const card = compareCardResolution(shelbyCar(), catalog(), 'auto_vs_auto', {evoGate: ALL_GATES_ON});
    assert.equal(card.source, 'saved_build_evo_calculated');
    assert.equal(card.stats.rank, 2698);
    assert.equal(card.provenanceKind, 'evo_calculated');
    assert.equal(card.verification.status, 'unverified');
    const evo = card.evoComparison;
    assert.equal(evo.provider, 'asec');
    const rank = evo.rows.find((row) => row.key === 'rank');
    assert.equal(rank.goldMax, 2548);
    assert.equal(rank.tuned, 2698);
    assert.equal(rank.delta, 150);
    assert.equal(rank.formatted.tone, 'positive');
    assert.match(rank.formatted.text, /^\+/);
    const handling = evo.rows.find((row) => row.key === 'handling');
    assert.equal(handling.formatted.tone, 'negative');
  });
});

test('Compare gate on: Calculated mode keeps EVO provenance', () => {
  withIndex(() => {
    const side = resolveCompareSide(shelbyCar(), catalog(), 'subject', 'calculated_vs_calculated', {evoGate: ALL_GATES_ON});
    assert.equal(side.source, 'saved_build_evo_calculated');
    assert.equal(side.basis, 'calculated_saved_build_evo_unverified');
    assert.equal(side.stats.rank, 2698);
  });
});

test('Compare gate off: EVO card withholds instead of showing Standard gold-max numbers', () => {
  withIndex(() => {
    const auto = compareCardResolution(shelbyCar(), catalog(), 'auto_vs_auto', {evoGate: ALL_GATES_OFF});
    assert.equal(auto.stats, null);
    assert.equal(auto.evoComparison, null);
    assert.match(auto.disclosure || '', /EVO Tuned withheld/);
    const calc = resolveCompareSide(shelbyCar(), catalog(), 'subject', 'calculated_vs_calculated', {evoGate: ALL_GATES_OFF});
    assert.equal(calc.stats, null);
    assert.equal(calc.basis, 'evo_tuned_withheld');
  });
});

test('Compare per-surface: Collection gate alone does not enable Compare', () => {
  withIndex(() => {
    const card = compareCardResolution(shelbyCar(), catalog(), 'auto_vs_auto', {
      evoGate: {...ALL_GATES_OFF, collectionAuto: true},
    });
    assert.notEqual(card.source, 'saved_build_evo_calculated');
  });
});

test('mixed EVO vs Standard deltas carry an EVO disclosure', () => {
  withIndex(() => {
    const row = compareLayoutRow(shelbyCar(), standardTwin(), catalog(), 'calculated_vs_calculated', {evoGate: ALL_GATES_ON});
    assert.equal(row.provenanceKind, 'evo_calculated');
    assert.match(row.deltaDisclosure || '', /EVO Tuned calculation/);
    assert.equal(row.cells.handling.delta, 51.97 - 58.97);
    const twin = compareCardResolution(standardTwin(), catalog(), 'calculated_vs_calculated', {evoGate: ALL_GATES_ON});
    const evo = compareCardResolution(shelbyCar(), catalog(), 'calculated_vs_calculated', {evoGate: ALL_GATES_ON});
    assert.match(evoDeltaDisclosure(evo, twin), /EVO Tuned calculation/);
    assert.equal(evoDeltaDisclosure(evo, evo), null);
    assert.equal(evoDeltaDisclosure(twin, twin), null);
  });
});

test('fixture ids are distinct', () => {
  assert.notEqual(SHELBY_ID, STANDARD_ID);
});
