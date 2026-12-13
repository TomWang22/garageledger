import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateProductionEvo,
  evaluateEvo,
  rejectsNaiveShelby,
  isCompatibleGoldMaxStandard,
} from '../src/evo-evaluate.js';
import {
  normalizeAsecEvoDocument,
  createEvoReferenceSelection,
  resolveSelectedEvoReference,
  buildEvoReferenceDocument,
  normalizeA9EvoDocument,
  getA9OnlyReferencePolicy,
} from '../src/evo-reference.js';

const SHELBY_ARCHETYPES = [
  {id: 'light', minWeight: 1391, maxWeight: 1541, handling: 7, rank: 200},
  {id: 'normal', minWeight: 1542, maxWeight: 1781, handling: 0, rank: 0},
  {id: 'heavy', minWeight: 1782, maxWeight: 2051, handling: -7, rank: -200},
  {id: 'overload', minWeight: 2052, maxWeight: 2231, handling: -12, rank: -350},
];

function nitro(boost = 13.1) {
  const mode = {accelBoost: 390, topSpeedBoost: boost, time: 5.56};
  return {
    basic: 52.93,
    nitro: {...mode},
    explosive: {accelBoost: 2305, topSpeedBoost: boost, time: 2.78},
    perfect: {accelBoost: 1255, topSpeedBoost: boost, time: 3.71},
    shock: {accelBoost: 7305, topSpeedBoost: boost, time: 2.09},
  };
}

function shelbyRawDoc() {
  return {
    info: {name: 'Ford Shelby GT350R'},
    stock: {
      weight: 1661,
      rank: 2548,
      topSpeed: {ground: 299.9, air: 387, realAir: 400, time: 10.23},
      accel: {ground: 75.06, air: 2.2},
      handling: {main: 58.97, steer: 40},
      nitro: nitro(),
    },
    archetypes: SHELBY_ARCHETYPES,
    parts: {
      engine: [
        {id: 'engine_stock', type: 'stock', name: 'V8', effects: {}},
        {id: 'engine_overload', type: 'overload', name: 'Cast Iron', effects: {weight: 120, rank: 200, 'topSpeed.ground': 3.3, 'topSpeed.air': 3.27, 'accel.air': 0.5}},
      ],
      drivetrain: [
        {id: 'drivetrain_stock', type: 'stock', name: 'Standard', effects: {speedCoeff: [0.000127528, 0.0473841, 10.23247]}},
        {id: 'drivetrain_overload1', type: 'overload', name: 'Heavyweight DT', effects: {weight: 105, rank: 150, 'accel.ground': 4.5, speedCoeff: [0.000270997, 0.0420033, 9.34173]}},
      ],
      nitroSys: [
        {id: 'nitroSys_stock', type: 'stock', name: 'Basic', effects: {}},
        {id: 'nitroSys_light1', type: 'light', name: 'Nextspeed', effects: {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 2.3}},
      ],
      nitroGainSys: [{id: 'nitroGainSys_stock', type: 'stock', name: 'Basic', effects: {}}],
      specialPack: [{id: 'specialPack_stock', type: 'stock', name: 'Empty', effects: {}}],
    },
  };
}

function goldMaxParts() {
  return {
    top_speed: {stage: 5, common: 5, rare: 5, epic: 2},
    acceleration: {stage: 5, common: 5, rare: 5, epic: 2},
    handling: {stage: 5, common: 5, rare: 5, epic: 2},
    nitro: {stage: 5, common: 5, rare: 5, epic: 2},
  };
}

const STOCK = {
  engine: 'engine_stock',
  drivetrain: 'drivetrain_stock',
  nitroSys: 'nitroSys_stock',
  nitroGainSys: 'nitroGainSys_stock',
  specialPack: 'specialPack_stock',
};

test('Shelby Cast Iron + Heavyweight DT: 2548→2698 Heavy 51.97; reject naïve 2898/58.97', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21, acquiredAt: 't0'});
  const result = evaluateProductionEvo({
    referenceBundle: bundle,
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: {...STOCK, engine: 'engine_overload', drivetrain: 'drivetrain_overload1'},
  });
  assert.equal(result.available, true);
  assert.equal(result.baseline.rank, 2548);
  assert.equal(result.tuned.rank, 2698);
  assert.equal(result.tuned.handling, 51.97);
  assert.equal(result.tuned.archetype.id, 'heavy');
  assert.equal(result.tuned.weight, 1886);
  assert.equal(result.naive.rank, 2898);
  assert.equal(result.naive.handling, 58.97);
  assert.equal(rejectsNaiveShelby(result), true);
  assert.ok(result.metrics.unsupported.some((row) => row.key === 'accel.air'));
});

test('missing gold-max standard configuration withholds calculation', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21});
  const result = evaluateProductionEvo({
    referenceBundle: bundle,
    standardParts: {top_speed: {stage: 0, common: 0, rare: 0, epic: 0}},
    expectedGoldMaxParts: goldMaxParts(),
    equipped: STOCK,
  });
  assert.equal(result.available, false);
  assert.equal(result.reason, 'standard_parts_not_gold_max');
});

test('unknown equipped slot withholds; stock selection is calculable', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21});
  const missing = evaluateProductionEvo({
    referenceBundle: bundle,
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: {...STOCK, engine: null},
  });
  assert.equal(missing.reason, 'missing_selection');
  const stock = evaluateProductionEvo({
    referenceBundle: bundle,
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: STOCK,
  });
  assert.equal(stock.available, true);
  assert.equal(stock.tuned.rank, 2548);
  assert.equal(stock.deltas.rank, 0);
});

test('invalid component identity fails closed', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21});
  const result = evaluateProductionEvo({
    referenceBundle: bundle,
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: {...STOCK, engine: 'engine_nope'},
  });
  assert.equal(result.available, false);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reason, 'missing_ref');
});

test('A9-only eligibility gate blocks production eval until policy allows', () => {
  const p1 = normalizeA9EvoDocument(shelbyRawDoc(), {displayName: 'McLaren P1'});
  assert.equal(p1.eligibility.a9_only, true);
  const gated = evaluateProductionEvo({
    referenceBundle: p1,
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: STOCK,
  });
  assert.equal(gated.reason, 'a9_only_eligibility_gated');
  const allowed = evaluateProductionEvo({
    referenceBundle: p1,
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: STOCK,
    options: {a9OnlyPolicyAllowed: true},
  });
  assert.equal(allowed.available, true);
});

test('incompatible reference version withholds', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21, acquiredAt: 'v1'});
  const result = evaluateProductionEvo({
    referenceBundle: bundle,
    referenceSelection: {provider: 'asec', version: 'v0', car_id: 'ford-shelby-gt350r'},
    standardParts: goldMaxParts(),
    expectedGoldMaxParts: goldMaxParts(),
    equipped: STOCK,
  });
  assert.equal(result.reason, 'incompatible_reference_version');
});

test('per-vehicle A9-only policy remains gated; catalogs retained', () => {
  const policy = getA9OnlyReferencePolicy('mclaren-p1');
  assert.equal(policy.status, 'gated');
  assert.equal(policy.a9_catalog_retained, true);
  assert.equal(policy.allow_reference_selection, false);
  for (const args of [
    {carId: 'mclaren-p1', provider: 'a9garage', mode: 'a9_only'},
    {carId: 'mclaren-p1', provider: 'asec', mode: 'merged_strict'},
    {carId: 'porsche-911-carrera-rs-3-8', provider: 'a9garage', mode: 'merged_strict'},
  ]) {
    const created = createEvoReferenceSelection(args);
    assert.equal(created.ok, false, JSON.stringify(args));
    assert.equal(created.reason, 'a9_only_vehicle_policy_gated');
  }
  const p1 = normalizeA9EvoDocument(shelbyRawDoc(), {displayName: 'McLaren P1'});
  const row = buildEvoReferenceDocument({a9Vehicles: [p1], acquiredAt: 't0'}).vehicles[0];
  const resolved = resolveSelectedEvoReference(row, {
    provider: 'a9garage',
    mode: 'merged_strict',
    car_id: 'mclaren-p1',
  });
  assert.equal(resolved.status, 'a9_only_vehicle_policy_gated');
  assert.equal(resolved.bundle, null);
  assert.ok(resolved.retained_a9_catalog);
});

test('explicit asec_only selection works for dual-source primary-aligned cars without merging', () => {
  const asec = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21, acquiredAt: 't0'});
  const a9doc = structuredClone(shelbyRawDoc());
  a9doc.parts.engine[1].effects = {weight: 120, rank: 200, 'topSpeed.ground': 3.3};
  a9doc.parts.nitroSys[1].effects = {weight: -45, rank: 50, 'nitro.basic': 2.75, 'nitro.nitro.topSpeedBoost': 15.4};
  const a9 = normalizeA9EvoDocument(a9doc, {displayName: 'Ford Shelby GT350R', acquiredAt: 't0'});
  const doc = buildEvoReferenceDocument({asecVehicles: [asec], a9Vehicles: [a9], acquiredAt: 't0'});
  const row = doc.vehicles[0];
  assert.equal(row.compatibility.semantic_primary_compatible, true);
  assert.equal(row.compatibility.status, 'primary_aligned');
  const merged = resolveSelectedEvoReference(row, {provider: 'asec', mode: 'merged_strict', car_id: row.car_id});
  assert.equal(merged.status, 'merged_strict_unavailable');
  const sel = createEvoReferenceSelection({
    carId: row.car_id,
    provider: 'asec',
    mode: 'asec_only',
    version: 't0',
    asecId: 21,
    semanticPrimaryCompatible: true,
  });
  assert.equal(sel.ok, true);
  const resolved = resolveSelectedEvoReference(row, sel.selection);
  assert.equal(resolved.status, 'ok');
  assert.equal(resolved.bundle.provider, 'asec');
});

test('core evaluateEvo still rejects naïve Shelby for research parity', () => {
  const bundle = normalizeAsecEvoDocument(shelbyRawDoc(), {asecId: 21});
  const catalog = {
    stock: bundle.stock,
    archetypes: bundle.archetypes.map((b) => ({
      id: b.id, minWeight: b.minWeight, maxWeight: b.maxWeight, handling: b.handling, rank: b.rank,
    })),
    parts: Object.fromEntries(
      Object.entries(bundle.parts).map(([cat, list]) => [cat, list.map((p) => ({id: p.id, type: p.type, effects: p.effects}))]),
    ),
  };
  const result = evaluateEvo(catalog, {...STOCK, engine: 'engine_overload', drivetrain: 'drivetrain_overload1'});
  assert.equal(result.rank, 2698);
  assert.equal(result.naive.rank, 2898);
});

test('gold-max helper distinguishes missing baseline from mismatch', () => {
  assert.equal(isCompatibleGoldMaxStandard({}, null).reason, 'missing_gold_max_baseline');
  assert.equal(isCompatibleGoldMaxStandard(goldMaxParts(), goldMaxParts()).ok, true);
});
