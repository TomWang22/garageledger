/**
 * Stage D4: EVO component acquisition stays separate from standard upgrade costs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {evoAcquisitionCost, evoInvestmentCoverage} from '../src/evo-investment.js';
import {investment} from '../src/analytics.js';
import {
  ALL_GATES_OFF,
  ALL_GATES_ON,
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  shelbyBundle,
  shelbyCar,
  shelbyEvoConfiguration,
  shelbyReference,
} from './helpers/evo-shelby-fixture.js';

const BOTH_UNOWNED = {engine: 'unowned', drivetrain: 'unowned'};

function car(options = {}) {
  return shelbyCar({evoConfiguration: shelbyEvoConfiguration(options)});
}

test('Standard cars are not applicable', () => {
  const standard = shelbyCar({evoConfiguration: shelbyEvoConfiguration({activeMode: 'standard'})});
  assert.equal(evoAcquisitionCost(standard, {gate: ALL_GATES_ON, bundle: shelbyBundle()}).status, 'not_applicable');
  assert.equal(evoAcquisitionCost(shelbyCar({evoConfiguration: null}), {gate: ALL_GATES_ON}).status, 'not_applicable');
});

test('investment gate off withholds EVO acquisition', () => {
  const result = evoAcquisitionCost(car({ownership: BOTH_UNOWNED}), {gate: ALL_GATES_OFF, bundle: shelbyBundle()});
  assert.equal(result.status, 'withheld');
  assert.equal(result.totals, null);
});

test('counts only equipped, unowned, non-stock components with separate currencies', () => {
  const result = evoAcquisitionCost(car({ownership: BOTH_UNOWNED}), {gate: ALL_GATES_ON, bundle: shelbyBundle()});
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.totals, {credits: 250000, ticket: 5, eip: 1});
  assert.deepEqual(result.required.map((row) => row.id).sort(), ['drivetrain_overload1', 'engine_overload']);
  assert.ok(!result.required.some((row) => row.id === 'nitroSys_light1'), 'never charges for merely available parts');
});

test('owned components are not charged', () => {
  const result = evoAcquisitionCost(car({ownership: {engine: 'owned', drivetrain: 'unowned'}}), {
    gate: ALL_GATES_ON,
    bundle: shelbyBundle(),
  });
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.totals, {credits: 0, ticket: 2, eip: 1});
});

test('unknown ownership is incomplete, not zero and not charged', () => {
  const result = evoAcquisitionCost(car({ownership: {drivetrain: 'unowned'}}), {gate: ALL_GATES_ON, bundle: shelbyBundle()});
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(result.unknownOwnership.map((row) => row.category), ['engine']);
  assert.deepEqual(result.totals, {credits: 0, ticket: 2, eip: 1});
});

test('missing price is incomplete disclosure, never zero-cost', () => {
  const result = evoAcquisitionCost(car({ownership: BOTH_UNOWNED}), {gate: ALL_GATES_ON, bundle: shelbyBundle({prices: false})});
  assert.equal(result.status, 'incomplete');
  assert.equal(result.unknownPrice.length, 2);
  assert.match(result.disclosure, /price/i);
});

test('incomplete EVO selection and missing bundle are incomplete', () => {
  const partial = evoAcquisitionCost(car({equipped: {...CAST_IRON_EQUIPPED, engine: null}, ownership: {drivetrain: 'unowned'}}), {
    gate: ALL_GATES_ON,
    bundle: shelbyBundle(),
  });
  assert.equal(partial.status, 'incomplete');
  assert.deepEqual(partial.missingSelections, ['engine']);
  const noBundle = evoAcquisitionCost(car({ownership: BOTH_UNOWNED}), {gate: ALL_GATES_ON, bundle: null});
  assert.equal(noBundle.status, 'incomplete');
  assert.equal(noBundle.reason, 'evo_reference_missing');
});

test('coverage separates complete totals from incomplete lower bounds; standard investment untouched', () => {
  const complete = car({ownership: BOTH_UNOWNED});
  const incomplete = {...car({ownership: {drivetrain: 'unowned'}}), raw: {...complete.raw, carId: `${SHELBY_ID}-b`}};
  const standard = shelbyCar({evoConfiguration: null});
  const bundleFor = () => shelbyBundle();
  const cov = evoInvestmentCoverage([complete, incomplete, standard], {gate: ALL_GATES_ON, bundleFor});
  assert.equal(cov.applicable, 2);
  assert.equal(cov.complete, 1);
  assert.equal(cov.incomplete, 1);
  assert.deepEqual(cov.totals, {credits: 250000, ticket: 5, eip: 1});
  assert.deepEqual(cov.lowerBound, {credits: 0, ticket: 2, eip: 1});
  const off = evoInvestmentCoverage([complete], {gate: ALL_GATES_OFF, bundleFor});
  assert.equal(off.withheld, 1);
  assert.equal(off.complete, 0);
  const standardCost = investment(complete, shelbyReference());
  assert.equal(standardCost.remaining, 0, 'standard schedule unaffected by EVO components');
});
