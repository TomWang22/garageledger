/**
 * Stage D: cross-workspace EVO resolution through the shared resolveSavedBuild.
 * Gates are injected per call so both withheld and activated paths are covered
 * independently of the shipped EVO_PRODUCT_GATE values.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearSavedBuildResolutionCache,
  evoReferenceBundleForCar,
  resolveSavedBuildForWorkspace,
} from '../src/saved-build-resolution.js';
import {evoSurfaceEnabled, EVO_WORKSPACE_SURFACES} from '../src/evo-product-gate.js';
import {setEvoReferenceIndex} from '../src/evo-reference-index.js';
import {resolveCollectionStats} from '../src/collection-display.js';
import {resolveGarageRank} from '../src/collection-rank.js';
import {
  ALL_GATES_OFF,
  ALL_GATES_ON,
  CAST_IRON_EQUIPPED,
  SHELBY_ID,
  shelbyCar,
  shelbyCatalog,
  shelbyEvoConfiguration,
  shelbyEvoIndex,
} from './helpers/evo-shelby-fixture.js';

function withIndex(index, fn) {
  setEvoReferenceIndex(index);
  clearSavedBuildResolutionCache();
  try {
    return fn();
  } finally {
    setEvoReferenceIndex(null);
    clearSavedBuildResolutionCache();
  }
}

test('per-surface gate maps every workspace surface', () => {
  for (const surface of EVO_WORKSPACE_SURFACES) {
    assert.equal(evoSurfaceEnabled(surface, ALL_GATES_OFF), false);
    assert.equal(evoSurfaceEnabled(surface, ALL_GATES_ON), true);
  }
  assert.equal(evoSurfaceEnabled('compare', {...ALL_GATES_OFF, compare: true}), true);
  assert.equal(evoSurfaceEnabled('collection', {...ALL_GATES_OFF, compare: true}), false);
  assert.throws(() => evoSurfaceEnabled('nowhere', ALL_GATES_ON), /Unknown EVO workspace surface/);
});

test('bundle lookup follows the saved provider selection only', () => {
  withIndex(shelbyEvoIndex(), () => {
    assert.equal(evoReferenceBundleForCar(shelbyCar())?.provider, 'asec');
    const noProvider = shelbyCar({evoConfiguration: shelbyEvoConfiguration({provider: null})});
    assert.equal(evoReferenceBundleForCar(noProvider), null);
  });
  assert.equal(evoReferenceBundleForCar(shelbyCar()), null);
});

test('gates off: active EVO withholds (no gold-max substitution)', () => {
  withIndex(shelbyEvoIndex(), () => {
    const result = resolveSavedBuildForWorkspace(shelbyCar(), shelbyCatalog(), {
      surface: 'collection',
      gate: ALL_GATES_OFF,
    });
    assert.equal(result.ok, false);
    assert.ok(result.unsupportedReasons.includes('evo_cross_workspace_gated'));
    assert.equal(result.rank, null);
    assert.equal(result.metrics.handling.value, null);
    assert.equal(result.evo?.active, true);
    assert.equal(result.evo?.available, false);
  });
});

test('gates on: complete EVO resolves tuned rank via the production evaluator', () => {
  withIndex(shelbyEvoIndex(), () => {
    const result = resolveSavedBuildForWorkspace(shelbyCar(), shelbyCatalog(), {
      surface: 'collection',
      gate: ALL_GATES_ON,
    });
    assert.equal(result.ok, true);
    assert.equal(result.rank?.value, 2698);
    assert.equal(result.rank?.basis, 'saved_build_evo_calculated');
    assert.equal(result.metrics.handling.value, 51.97);
    assert.equal(result.metrics.handling.basis, 'saved_build_evo_calculated');
    assert.equal(result.evo?.baseline?.rank, 2548);
    assert.equal(result.evo?.deltas?.rank, 150);
  });
});

test('gates on: incomplete EVO withholds and never falls back to gold-max', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({
      equipped: {...CAST_IRON_EQUIPPED, engine: null},
    })});
    const result = resolveSavedBuildForWorkspace(car, shelbyCatalog(), {surface: 'collection', gate: ALL_GATES_ON});
    assert.equal(result.ok, false);
    assert.ok(result.unsupportedReasons.includes('evo_configuration_incomplete'));
    assert.equal(result.rank, null);
    assert.notEqual(result.metrics.handling.value, 58.97);
  });
});

test('gates on: missing EVO index withholds with evo_reference_missing', () => {
  withIndex(null, () => {
    const result = resolveSavedBuildForWorkspace(shelbyCar(), shelbyCatalog(), {surface: 'collection', gate: ALL_GATES_ON});
    assert.equal(result.ok, false);
    assert.ok(result.unsupportedReasons.includes('evo_reference_missing'));
  });
});

test('gates on: non-gold-max standard parts withhold', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({gold: false});
    const result = resolveSavedBuildForWorkspace(car, shelbyCatalog(), {surface: 'collection', gate: ALL_GATES_ON});
    assert.equal(result.ok, false);
    assert.equal(result.rank, null);
  });
});

test('per-surface: Compare on while Collection off', () => {
  withIndex(shelbyEvoIndex(), () => {
    const gate = {...ALL_GATES_OFF, compare: true};
    const collection = resolveSavedBuildForWorkspace(shelbyCar(), shelbyCatalog(), {surface: 'collection', gate});
    const compare = resolveSavedBuildForWorkspace(shelbyCar(), shelbyCatalog(), {surface: 'compare', gate});
    assert.equal(collection.ok, false);
    assert.equal(compare.rank?.value, 2698);
  });
});

test('Standard active mode is unaffected by EVO gates', () => {
  withIndex(shelbyEvoIndex(), () => {
    const car = shelbyCar({evoConfiguration: shelbyEvoConfiguration({activeMode: 'standard'})});
    const off = resolveSavedBuildForWorkspace(car, shelbyCatalog(), {surface: 'collection', gate: ALL_GATES_OFF});
    const on = resolveSavedBuildForWorkspace(car, shelbyCatalog(), {surface: 'collection', gate: ALL_GATES_ON});
    assert.equal(off.metrics.handling.basis, 'saved_build_calculated');
    assert.equal(on.metrics.handling.basis, 'saved_build_calculated');
    assert.equal(on.metrics.handling.value, 58.97);
    assert.equal(on, off);
  });
});

test('Collection Auto emits saved_build_evo_calculated when gate on', () => {
  withIndex(shelbyEvoIndex(), () => {
    const shown = resolveCollectionStats(shelbyCar(), {mode: 'Auto', catalog: shelbyCatalog(), evoGate: ALL_GATES_ON});
    assert.equal(shown.source, 'saved_build_evo_calculated');
    assert.equal(shown.stats.rank, 2698);
    assert.equal(shown.metricBases.rank, 'saved_build_evo_calculated');
    assert.equal(shown.metricBases.handling, 'saved_build_evo_calculated');
    assert.match(shown.label, /EVO/);
    assert.match(shown.provenance, /unverified/);
  });
});

test('Collection Auto withholds EVO when gate off and discloses why', () => {
  withIndex(shelbyEvoIndex(), () => {
    const shown = resolveCollectionStats(shelbyCar(), {mode: 'Auto', catalog: shelbyCatalog(), evoGate: ALL_GATES_OFF});
    assert.notEqual(shown.source, 'saved_build_evo_calculated');
    assert.equal(shown.stats?.rank ?? null, null);
    assert.match(shown.disclosure || '', /EVO Tuned withheld/);
  });
});

test('Collection Calculated emits EVO source when gate on; withheld when off', () => {
  withIndex(shelbyEvoIndex(), () => {
    const on = resolveCollectionStats(shelbyCar(), {mode: 'Calculated', catalog: shelbyCatalog(), evoGate: ALL_GATES_ON});
    assert.equal(on.source, 'saved_build_evo_calculated');
    assert.equal(on.stats.rank, 2698);
    const off = resolveCollectionStats(shelbyCar(), {mode: 'Calculated', catalog: shelbyCatalog(), evoGate: ALL_GATES_OFF});
    assert.equal(off.source, 'unavailable');
    assert.match(off.label, /EVO/);
  });
});

test('garage rank uses EVO basis when gate on; imported rank stays independent when off', () => {
  withIndex(shelbyEvoIndex(), () => {
    const on = resolveGarageRank(shelbyCar(), {catalog: shelbyCatalog(), displayMode: 'Auto', evoGate: ALL_GATES_ON});
    assert.equal(on.rank, 2698);
    assert.equal(on.source, 'saved_build_evo_calculated');
    assert.equal(on.label, 'EVO calculated');
    const off = resolveGarageRank(shelbyCar(), {catalog: shelbyCatalog(), displayMode: 'Auto', evoGate: ALL_GATES_OFF});
    assert.equal(off.source, 'imported_manual_rank');
    assert.equal(off.rank, 2548);
  });
});

test('garage rank fallback reads saved.rank.basis instead of assuming Standard', () => {
  withIndex(shelbyEvoIndex(), () => {
    const savedBuild = resolveSavedBuildForWorkspace(shelbyCar(), shelbyCatalog(), {surface: 'collection', gate: ALL_GATES_ON});
    for (const displayMode of ['Auto', 'Calculated']) {
      const rank = resolveGarageRank(shelbyCar(), {
        catalog: shelbyCatalog(),
        displayMode,
        evoGate: ALL_GATES_ON,
        resolution: {source: 'tracker', stats: {rank: null}, savedBuild},
      });
      assert.equal(rank.rank, 2698, displayMode);
      assert.equal(rank.source, 'saved_build_evo_calculated', displayMode);
    }
  });
});

test('no catalog publish: production index stays empty without injection', () => {
  setEvoReferenceIndex(null);
  assert.equal(evoReferenceBundleForCar({raw: {carId: SHELBY_ID}, evo_configuration: shelbyEvoConfiguration()}), null);
});
